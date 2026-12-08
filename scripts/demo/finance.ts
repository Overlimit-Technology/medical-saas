/**
 * Finanzas de la demo con los servicios reales: convenios y tarifas, reglas de comisión, una caja por día con sus
 * cobros (cada uno marca la cita pagada), deudas, una devolución, egresos de caja, gastos con proveedores,
 * cuentas por cobrar a convenios y liquidaciones de profesionales de meses anteriores (aprobadas, emitidas y pagadas).
 * Todo se crea «ahora» y después se corre a la fecha que corresponde.
 */
import { prisma } from "@/lib/prisma";
import * as Cash from "@/server/cash/CashService";
import * as Agreements from "@/server/agreements/AgreementsService";
import * as Expenses from "@/server/expenses/ExpensesService";
import * as Payroll from "@/server/professional-payouts/PayrollService";
import { ProfessionalInvoicesService } from "@/server/professional-payouts/ProfessionalInvoicesService";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { CLINICS, type ClinicKey } from "./config";
import type { Ctx } from "./base";
import type { ApptRec, PatientRec } from "./agenda";
import { addMinutes, at, dayOffset, inBatches, log, monthOf, previousMonth, rng, today } from "./lib";

type Session = { userId: string; clinicId: string; role: string; permissions: string[]; isSuperAdmin: boolean };

async function sessionOf(userId: string, clinicId: string): Promise<Session> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, permissions: true } });
  return { userId, clinicId, role: u.role, permissions: u.permissions, isSuperAdmin: false };
}

async function retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (i < tries - 1 && /Unable to start|timeout|timed out|Connection terminated|ECONNRESET|correlativo|No se pudo crear el cobro|P2002|Unique constraint|deadlock|could not serialize|expired transaction|Transaction API error|Unable to start a transaction/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
        continue;
      }
      throw e;
    }
  }
}

type AgreementMap = Map<string, { agreementId: string; treatmentIds: Set<string> }>;

async function seedAgreements(ctx: Ctx, admin: Session, patients: PatientRec[]): Promise<AgreementMap> {
  log("Finanzas", "convenios");
  const t = ctx.treatments.centro;
  const from = dayOffset(-150);
  const defs = [
    {
      input: { name: "Isapre Colmena", kind: "ISAPRE" as const, taxId: "96.478.610-0", contactName: "Mesa de convenios", contactEmail: "convenios.colmena@demo.zensya.cl", paymentTermDays: 30 },
      tariffs: [
        { treatmentId: t.kine_sesion.id, coverageKind: "PERCENT" as const, coverageValue: 60 },
        { treatmentId: t.kine_evaluacion.id, coverageKind: "PERCENT" as const, coverageValue: 60 },
        { treatmentId: t.med_consulta.id, coverageKind: "PERCENT" as const, coverageValue: 50 },
      ],
    },
    {
      input: { name: "Isapre Banmédica", kind: "ISAPRE" as const, taxId: "96.572.800-7", contactName: "Convenios prestadores", contactEmail: "prestadores.banmedica@demo.zensya.cl", paymentTermDays: 45 },
      tariffs: [
        { treatmentId: t.med_consulta.id, coverageKind: "PERCENT" as const, coverageValue: 40 },
        { treatmentId: t.psi_sesion.id, coverageKind: "AMOUNT" as const, coverageValue: 15000 },
      ],
    },
    {
      input: { name: "Convenio Constructora Andes", kind: "EMPRESA" as const, taxId: "76.889.120-4", contactName: "Recursos Humanos", contactEmail: "rrhh.andes@demo.zensya.cl", paymentTermDays: 30, notes: "Trabajadores y cargas. Factura mensual." },
      tariffs: [
        { treatmentId: t.nut_consulta.id, price: 25000, coverageKind: "PERCENT" as const, coverageValue: 50 },
        { treatmentId: t.nut_control.id, price: 18000, coverageKind: "PERCENT" as const, coverageValue: 50 },
        { treatmentId: t.odo_limpieza.id, price: 40000, coverageKind: "AMOUNT" as const, coverageValue: 20000 },
      ],
    },
  ];
  const map: AgreementMap = new Map();
  const centro = patients.filter((p) => p.clinic === "centro");
  const r = rng(5);
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const a = await Agreements.createAgreement(admin, d.input as never);
    const agreementId = (a as { id: string }).id;
    for (const tariff of d.tariffs) await Agreements.addTariff(admin, agreementId, { ...tariff, validFrom: from } as never);
    const members = i === 0 ? [centro.find((p) => p.showcase === "francisca")!, ...centro.filter((p) => !p.showcase).slice(0, 5)] : centro.filter((p) => !p.showcase).slice(5 + (i - 1) * 6, 11 + (i - 1) * 6);
    for (const p of members) {
      await Agreements.savePatientAgreement(admin, p.id, { agreementId, memberNumber: `${r.int(10_000_000, 20_000_000)}`, holderName: p.fullName });
      map.set(p.id, { agreementId, treatmentIds: new Set(d.tariffs.map((x) => x.treatmentId)) });
    }
  }
  return map;
}

async function seedCommissionRules(ctx: Ctx) {
  log("Finanzas", "reglas de comisión");
  for (const k of ["centro", "vina"] as const) {
    const admin = await sessionOf(ctx.ownerId, CLINICS[k].id);
    await Payroll.saveCommissionRule(admin, { doctorId: "demo_u_medicina", kind: "PERCENT", value: 50 });
    await Payroll.saveCommissionRule(admin, { doctorId: "demo_u_medicina", treatmentId: ctx.treatments[k].med_certificado.id, kind: "AMOUNT", value: 5000 });
  }
}

const METHOD_POOL: Cash.Method[] = ["DEBIT", "DEBIT", "DEBIT", "CREDIT", "CREDIT", "CASH", "CASH", "TRANSFER"];

async function seedCash(ctx: Ctx, appts: ApptRec[], agreements: AgreementMap) {
  const r = rng(99);
  const now = new Date();
  const todayStr = today();
  let charged = 0;
  const total = appts.filter((a) => a.charge).length;
  log("Finanzas", `caja: ${total} cobros`);

  // Las sedes van en paralelo (cada una tiene su caja y su correlativo de cobros).
  await Promise.all((Object.keys(CLINICS) as ClinicKey[]).map(async (k) => {
    const clinicId = CLINICS[k].id;
    const cashier = await sessionOf(k === "basica" ? ctx.adminBasicaId : ctx.recepcionId, clinicId);
    const admin = await sessionOf(k === "basica" ? ctx.adminBasicaId : ctx.ownerId, clinicId);
    const days = Array.from(new Set(appts.filter((a) => a.clinic === k && a.charge).map((a) => a.date))).sort();
    let debts = 0;
    let refunded = false;

    for (const date of days) {
      const isToday = date === todayStr;
      const opening = 50000;
      const shift = await Cash.openShift(cashier, { registerId: ctx.registers[k], openingAmount: opening });
      const dayAppts = appts.filter((a) => a.clinic === k && a.date === date && a.charge);
      const sales: Array<{ id: string; at: Date; appt: ApptRec }> = [];

      await inBatches(dayAppts, 8, async (a) => {
        const t = ctx.treatments[k][a.treatmentKey] ?? Object.values(ctx.treatments[k])[0];
        const ag = agreements.get(a.patientId);
        const useAgreement = ag && ag.treatmentIds.has(t.id) ? ag.agreementId : null;
        const withDiscount = !useAgreement && r.chance(0.06);
        const seller = withDiscount ? admin : cashier;
        const sale = await retry(() =>
          Cash.createSale(seller, {
            appointmentId: a.id,
            items: [{ treatmentId: t.id, quantity: 1 }],
            agreementId: useAgreement,
            discount: withDiscount ? { kind: "PERCENT", value: 10, reason: "Descuento adulto mayor" } : null,
          })
        );
        const balance = sale.balance;
        if (balance > 0) {
          // Unas pocas quedan como deuda (pago parcial) para ver «Deudas».
          const partial = debts < 3 && t.price >= 40000 && r.chance(0.25);
          const amount = partial ? Math.round(balance / 2 / 1000) * 1000 : balance;
          const method = r.pick(METHOD_POOL);
          await retry(() =>
            Cash.addPayments(cashier, {
              saleId: sale.id,
              shiftId: shift.id,
              payments: [
                {
                  method,
                  amount,
                  received: method === "CASH" ? Math.ceil(amount / 10000) * 10000 : null,
                  reference: method === "TRANSFER" ? `OP-${r.int(100000, 999999)}` : null,
                },
              ],
            })
          );
          if (partial) debts += 1;
        }
        sales.push({ id: sale.id, at: addMinutes(a.endAt, 4), appt: a });
        charged += 1;
        if (charged % 50 === 0) log("Finanzas", `cobros ${charged}/${total}`);
      });

      // Movimientos de caja: compras menores y retiro al banco los viernes.
      const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
      if (r.chance(0.25)) {
        await Cash.addEntry(cashier, { type: "EXPENSE", amount: r.pick([4500, 8900, 12500]), method: "CASH", description: r.pick(["Agua y café para sala de espera", "Artículos de aseo", "Despacho de documentos"]), shiftId: shift.id });
      }
      if (wd === 5 && !isToday) {
        // Se deposita el efectivo del día, dejando el fondo de caja.
        const cash = (await Cash.expectedByMethod(shift.id, opening)).CASH ?? 0;
        const amount = Math.floor((cash - opening) / 10000) * 10000;
        if (amount >= 10000) await Cash.addEntry(admin, { type: "WITHDRAWAL", amount, method: "CASH", description: "Depósito en banco", shiftId: shift.id });
      }
      // Una devolución (paciente que pagó dos veces).
      if (!refunded && k === "centro" && date >= dayOffset(-20) && sales.length) {
        const s0 = sales[0];
        const full = await prisma.sale.findUnique({ where: { id: s0.id }, select: { paidTotal: true } });
        if (full && full.paidTotal >= 10000) {
          await Cash.refundSale(admin, { saleId: s0.id, amount: 10000, method: "TRANSFER", reason: "Se cobró dos veces el bono", shiftId: shift.id });
          refunded = true;
        }
      }

      // Fechas: todo lo del turno queda en su día.
      const openAt = at(date, "08:15");
      const closeAt = at(date, "19:40");
      await backdateSales(sales);
      await Promise.all([
        prisma.$executeRaw`UPDATE "CashEntry" SET "createdAt" = ${at(date, "13:10")} WHERE "shiftId" = ${shift.id}`,
        prisma.$executeRaw`UPDATE "Refund" SET "createdAt" = ${at(date, "17:30")} WHERE "shiftId" = ${shift.id}`,
      ]);

      if (isToday && now < closeAt) {
        // La caja de hoy queda abierta para cobrar en vivo.
        await prisma.$executeRaw`UPDATE "CashShift" SET "openedAt" = ${openAt}, "createdAt" = ${openAt} WHERE id = ${shift.id}`;
        continue;
      }
      const expected = await Cash.expectedByMethod(shift.id, opening);
      const counted: Record<string, number> = { ...expected };
      const short = r.chance(0.06);
      if (short) counted.CASH = Math.max(0, (counted.CASH ?? 0) - 2000);
      await Cash.closeShift(cashier, { shiftId: shift.id, counted, comment: short ? "Faltan $2.000: vuelto mal entregado en la mañana." : null });
      await prisma.$executeRaw`UPDATE "CashShift" SET "openedAt" = ${openAt}, "createdAt" = ${openAt}, "closedAt" = ${closeAt} WHERE id = ${shift.id}`;
    }
  }));
  await repairBridges(appts);
}

/** Corre a su hora los cobros de un día, con un solo comando por tabla. */
async function backdateSales(sales: Array<{ id: string; at: Date; appt: ApptRec }>) {
  if (!sales.length) return;
  const ids = sales.map((s) => s.id);
  const appIds = sales.map((s) => s.appt.id);
  const at0 = sales.map((s) => s.at.toISOString());
  const at1 = sales.map((s) => addMinutes(s.at, 1).toISOString());
  const utc = `(v.at::timestamptz AT TIME ZONE 'UTC')`;
  const from = `FROM unnest($1::text[], $2::text[]) AS v(id, at)`;
  await Promise.all([
    prisma.$executeRawUnsafe(`UPDATE "Sale" t SET "createdAt" = ${utc}, "updatedAt" = ${utc} ${from} WHERE t.id = v.id`, ids, at0),
    prisma.$executeRawUnsafe(`UPDATE "SalePayment" t SET "createdAt" = ${utc} ${from} WHERE t."saleId" = v.id`, ids, at1),
    prisma.$executeRawUnsafe(`UPDATE "SaleDiscount" t SET "createdAt" = ${utc} ${from} WHERE t."saleId" = v.id`, ids, at0),
    prisma.$executeRawUnsafe(`UPDATE "AgreementReceivable" t SET "createdAt" = ${utc} ${from} WHERE t."saleId" = v.id`, ids, at0),
    prisma.$executeRawUnsafe(`UPDATE "PaymentHistory" t SET "recordedAt" = ${utc}, "createdAt" = ${utc} ${from} WHERE t."appointmentId" = v.id`, appIds, at1),
  ]);
}

/**
 * La caja refleja cada cobro pagado en la cita (modelo antiguo que leen agenda, reportes y liquidaciones). Si ese
 * paso falló (lo registra y sigue), se repite aquí con la fecha del cobro.
 */
async function repairBridges(appts: ApptRec[]) {
  const byId = new Map(appts.map((a) => [a.id, a]));
  const clinicIds = Object.values(CLINICS).map((c) => c.id);
  const unpaid = await prisma.appointment.findMany({ where: { clinicId: { in: clinicIds }, paymentStatus: { not: "PAID" } }, select: { id: true } });
  const sales = await prisma.sale.findMany({
    where: { clinicId: { in: clinicIds }, status: "PAID", appointmentId: { in: unpaid.map((u) => u.id) } },
    select: { clinicId: true, appointmentId: true, total: true, createdAt: true, items: { select: { treatmentId: true } }, payments: { select: { method: true } } },
  });
  for (const s of sales) {
    const treatmentId = s.items.find((i) => i.treatmentId)?.treatmentId;
    if (!treatmentId || !s.appointmentId || s.total <= 0) continue;
    const m = s.payments[0]?.method;
    const method = m === "CASH" || m === "DEBIT" || m === "CREDIT" || m === "TRANSFER" ? m : "OTHER";
    const a = byId.get(s.appointmentId);
    await retry(() =>
      AppointmentsService.updatePayment(s.appointmentId!, { clinicId: s.clinicId, treatmentId, status: "PAID", amount: s.total, method, notes: null, performedAt: a?.startAt, recordedAt: addMinutes(s.createdAt, 1) } as never)
    );
  }
  if (sales.length) log("Finanzas", `${sales.length} cobros reflejados de nuevo en su cita`);
}

async function seedReceivables(ctx: Ctx) {
  const admin = await sessionOf(ctx.ownerId, ctx.clinics.centro);
  const rows = await prisma.agreementReceivable.findMany({ where: { clinicId: ctx.clinics.centro }, orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, amount: true } });
  const cutPaid = at(dayOffset(-35), "00:00");
  const cutInvoiced = at(dayOffset(-12), "00:00");
  let n = 0;
  for (const row of rows) {
    n += 1;
    if (row.createdAt < cutInvoiced) {
      await Agreements.updateReceivable(admin, row.id, { action: "invoice", invoiceRef: `F-${1200 + Math.floor(n / 6)}`, invoicedAt: dayOffset(-30) });
      if (row.createdAt < cutPaid) await Agreements.updateReceivable(admin, row.id, { action: "pay", paidAmount: row.amount, paymentRef: `TR-${880 + n}`, paidAt: dayOffset(-5) });
    }
  }
  log("Finanzas", `${rows.length} cuentas por cobrar a convenios`);
}

async function seedExpenses(ctx: Ctx) {
  log("Finanzas", "gastos y proveedores");
  for (const k of Object.keys(CLINICS) as ClinicKey[]) {
    const s = await sessionOf(k === "basica" ? ctx.adminBasicaId : ctx.ownerId, CLINICS[k].id);
    const sup = async (name: string, taxId: string) => ((await Expenses.saveSupplier(s, { name, taxId, email: `${name.split(" ")[0].toLowerCase()}@demo.zensya.cl` })) as { id: string }).id;
    const cat = async (name: string) => ((await Expenses.createCategory(s, name)) as { id: string }).id;
    const landlord = await sup("Inmobiliaria Los Leones", "76.101.202-3");
    const supplies = await sup(k === "centro" ? "Dental Chile SpA" : "Insumos Médicos del Sur", "77.303.404-5");
    const power = await sup("Compañía Eléctrica Demo", "96.505.606-7");
    const agency = k === "centro" ? await sup("Agencia Pixel Marketing", "77.707.808-9") : null;
    const [cRent, cSupplies, cUtilities, cMarketing] = [await cat("Arriendo"), await cat("Insumos clínicos"), await cat("Servicios básicos"), await cat("Marketing")];
    const centers =
      k === "centro"
        ? { odonto: ((await Expenses.saveCostCenter(s, { name: "Odontología" })) as { id: string }).id, kine: ((await Expenses.saveCostCenter(s, { name: "Kinesiología" })) as { id: string }).id, adm: ((await Expenses.saveCostCenter(s, { name: "Administración" })) as { id: string }).id }
        : null;
    const rent = k === "centro" ? 2_400_000 : 650_000;
    for (let m = 2; m >= 0; m--) {
      const month = previousMonth(monthOf(today()), m);
      const day5 = `${month}-05`;
      const paid = day5 <= today();
      await Expenses.createExpense(s, { supplierId: landlord, categoryId: cRent, costCenterId: centers?.adm ?? null, description: `Arriendo ${month}`, amount: rent, date: day5, dueDate: day5, documentRef: `FE-${month.replace("-", "")}`, paid: paid ? { date: day5, method: "TRANSFER" } : null });
      const day12 = `${month}-12`;
      if (day12 <= today()) {
        await Expenses.createExpense(s, { supplierId: supplies, categoryId: cSupplies, costCenterId: centers?.odonto ?? null, description: "Insumos del mes (guantes, resinas, anestesia)", amount: k === "centro" ? 385_000 : 120_000, date: day12, paid: { date: day12, method: "CREDIT" } });
        await Expenses.createExpense(s, { supplierId: power, categoryId: cUtilities, description: `Electricidad ${month}`, amount: k === "centro" ? 148_000 : 52_000, date: day12, dueDate: `${month}-25`, paid: m > 0 ? { date: `${month}-20`, method: "TRANSFER" } : null });
      }
      if (agency && `${month}-02` <= today()) {
        await Expenses.createExpense(s, { supplierId: agency, categoryId: cMarketing, costCenterId: centers?.adm ?? null, description: "Pauta Instagram y Google", amount: 350_000, date: `${month}-02`, paid: { date: `${month}-02`, method: "CREDIT" } });
      }
    }
    if (k === "centro") {
      // Una por pagar que vence pronto y otra vencida: aparecen en «Por pagar».
      await Expenses.createExpense(s, { supplierId: supplies, categoryId: cSupplies, costCenterId: centers?.kine ?? null, description: "Bandas elásticas y balones (kine)", amount: 96_000, date: dayOffset(-3), dueDate: dayOffset(5), documentRef: "F-55120" });
      await Expenses.createExpense(s, { supplierId: supplies, categoryId: cSupplies, costCenterId: centers?.odonto ?? null, description: "Mantención autoclave", amount: 180_000, date: dayOffset(-20), dueDate: dayOffset(-2), documentRef: "F-55087" });
    }
  }
}

async function seedPayroll(ctx: Ctx) {
  log("Finanzas", "liquidaciones");
  const thisMonth = monthOf(today());
  const [prev2, prev1] = [previousMonth(thisMonth, 2), previousMonth(thisMonth, 1)];
  for (const k of ["centro", "vina", "basica"] as const) {
    const s = await sessionOf(k === "basica" ? ctx.adminBasicaId : ctx.ownerId, CLINICS[k].id);
    if (k === "centro") {
      await Payroll.addAdjustment(s, { doctorId: "demo_u_kinesiologia", month: prev1, kind: "BONUS", mode: "AMOUNT", value: 50000, reason: "Bono por cubrir turnos de la tarde" });
      await Payroll.addAdjustment(s, { doctorId: "demo_u_nutricion", month: prev1, kind: "ADVANCE", mode: "AMOUNT", value: 100000, reason: "Anticipo solicitado el 15" });
      await Payroll.addAdjustment(s, { doctorId: "demo_u_dermatologia", month: thisMonth, kind: "DEDUCTION", mode: "AMOUNT", value: 35000, reason: "Insumos de láser descontados" });
    }
    for (const month of [prev2, prev1]) {
      const approved = await Payroll.approveMonth(s, month).catch((e) => {
        log("Finanzas", `no se aprobó ${month} en ${k}: ${e instanceof Error ? e.message : e}`);
        return [] as string[];
      });
      const invoices = await prisma.professionalInvoice.findMany({ where: { clinicId: s.clinicId, month }, select: { id: true, doctorId: true } });
      const endOfMonth = at(`${month}-28`, "18:00");
      for (let i = 0; i < invoices.length; i++) {
        const inv = invoices[i];
        const issue = month === prev2 || i % 2 === 0;
        if (issue) await ProfessionalInvoicesService.markIssued({ clinicId: s.clinicId, id: inv.id, actorUserId: s.userId, actorRole: "ADMIN", invoiceNumber: String(3000 + i + (month === prev2 ? 0 : 50)) });
        const pay = month === prev2;
        if (pay) await ProfessionalInvoicesService.setStatus({ clinicId: s.clinicId, id: inv.id, status: "PAID", actorUserId: s.userId, actorRole: "ADMIN" } as never);
        const approvedAt = addMinutes(endOfMonth, 4 * 24 * 60);
        await prisma.$executeRaw`UPDATE "ProfessionalInvoice" SET "approvedAt" = ${approvedAt}, "createdAt" = ${approvedAt},
          "issuedAt" = CASE WHEN "issuedAt" IS NULL THEN NULL ELSE ${addMinutes(approvedAt, 2 * 24 * 60)}::timestamp END,
          "paidAt" = CASE WHEN "paidAt" IS NULL THEN NULL ELSE ${addMinutes(approvedAt, 6 * 24 * 60)}::timestamp END
          WHERE id = ${inv.id}`;
      }
      log("Finanzas", `${k} ${month}: ${approved.length} aprobadas`);
    }
  }
}

export async function seedFinance(ctx: Ctx, patients: PatientRec[], appts: ApptRec[]) {
  const admin = await sessionOf(ctx.ownerId, ctx.clinics.centro);
  const agreements = await seedAgreements(ctx, admin, patients);
  await seedCommissionRules(ctx);
  await seedCash(ctx, appts, agreements);
  await seedReceivables(ctx);
  await seedExpenses(ctx);
  await seedPayroll(ctx);
}

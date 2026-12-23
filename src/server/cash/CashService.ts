/**
 * Caja completa: turnos, cobros con ítems, pagos mixtos, abonos y deuda, descuentos con tope,
 * anulaciones, devoluciones, egresos y arqueo. Montos en pesos enteros.
 * Todo filtra por sede y exige turno abierto para mover dinero. Nada se borra: se anula.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { canUseCaja } from "@/lib/navigation";
import { AuditService } from "@/server/audit/AuditService";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { publish } from "@/server/realtime/bus";
import { chileDateString } from "@/lib/chileTime";
import { commissionFor, pickCommissionRule } from "@/lib/professional-payouts/liquidation";
import { pickTariff, saleCoverage, type TariffLike } from "@/lib/agreements/coverage";
import { checkoutAgreements } from "@/server/agreements/AgreementsService";
import { requireFeature } from "@/server/plans/EntitlementsService";

export type CashSession = { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };
export type Authorization = { email: string; password: string } | null | undefined;

// 3.1: ONLINE = pago en línea (caja automática «Pagos en línea»).
// 3.4: EXTERNAL_CARD = tarjeta en una máquina de un banco sin convenio (se cruza con la cartola).
export const METHODS = ["CASH", "DEBIT", "CREDIT", "TRANSFER", "BONO", "OTHER", "ONLINE", "EXTERNAL_CARD"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = { CASH: "Efectivo", DEBIT: "Débito", CREDIT: "Crédito", TRANSFER: "Transferencia", BONO: "Bono", OTHER: "Otro", ONLINE: "Pago en línea", EXTERNAL_CARD: "Tarjeta en máquina externa" };

/** Error con código para que la pantalla sepa pedir la autorización del Administrador. */
export class CashError extends Error {
  constructor(message: string, public code: "AUTH_REQUIRED" | "NO_SHIFT" | "INVALID" | "NOT_FOUND" | "CONFLICT" = "INVALID") {
    super(message);
  }
}

export const isAdmin = (s: CashSession) => s.role === "ADMIN" || s.isSuperAdmin === true;
const int = (n: unknown) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : NaN);
const name = (p: { firstName: string; lastName: string } | null | undefined, fallback = "") => (p ? `${p.firstName} ${p.lastName}`.trim() : fallback);

function requireCaja(s: CashSession) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
}

// ---------------------------------------------------------------------------
// Configuración y autorizaciones
// ---------------------------------------------------------------------------

export type CashSettings = { discountLimitPercent: number };
const DEFAULT_SETTINGS: CashSettings = { discountLimitPercent: 10 };

export async function cashSettings(clinicId: string): Promise<CashSettings> {
  const row = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { cashSettings: true } });
  const raw = (row?.cashSettings ?? {}) as Partial<CashSettings>;
  const limit = int(raw.discountLimitPercent);
  return { discountLimitPercent: Number.isFinite(limit) && limit >= 0 && limit <= 100 ? limit : DEFAULT_SETTINGS.discountLimitPercent };
}

/**
 * Autorización de una acción sensible. El Administrador se autoriza a sí mismo; cualquier otro
 * necesita que un Administrador de la sede escriba su correo y contraseña en ese momento.
 * Devuelve el id de quien autorizó.
 */
export async function authorize(s: CashSession, auth: Authorization, action: string): Promise<string> {
  if (isAdmin(s)) return s.userId;
  if (!auth?.email || !auth.password) throw new CashError("Esta acción necesita la autorización de un Administrador.", "AUTH_REQUIRED");
  const admin = await prisma.user.findFirst({
    where: { email: auth.email.trim().toLowerCase(), role: "ADMIN", status: "ACTIVE", clinicMemberships: { some: { clinicId: s.clinicId, status: "ACTIVE" } } },
    select: { id: true, passwordHash: true },
  });
  const ok = admin?.passwordHash ? await verifyPassword(auth.password, admin.passwordHash) : false;
  if (!admin || !ok) {
    await AuditService.log("cash.authorization.denied", s.userId, `action=${action}`);
    throw new CashError("El correo o la contraseña del Administrador no son correctos.", "AUTH_REQUIRED");
  }
  await AuditService.log("cash.authorization.granted", admin.id, `action=${action} requestedBy=${s.userId}`);
  return admin.id;
}

async function alertAdmins(s: CashSession, title: string, message: string) {
  try {
    await InternalAlertsService.createAndDispatch({
      origin: "",
      clinicId: s.clinicId,
      actorUserId: s.userId,
      actorRole: s.role as "ADMIN" | "SECRETARY" | "DOCTOR",
      eventType: "CUSTOM",
      title,
      message,
      targetRoles: ["ADMIN"],
      includeActor: false,
      dispatchEmail: false,
    } as never);
  } catch {
    // El aviso es un extra: la operación de caja no depende de él.
  }
}

// ---------------------------------------------------------------------------
// Cajas y turnos
// ---------------------------------------------------------------------------

export async function listRegisters(s: CashSession) {
  requireCaja(s);
  let registers = await prisma.cashRegister.findMany({ where: { clinicId: s.clinicId, active: true, kind: "MANUAL" }, orderBy: { createdAt: "asc" } });
  if (!registers.length) {
    registers = [await prisma.cashRegister.create({ data: { clinicId: s.clinicId, name: "Caja principal" } })];
  }
  const open = await prisma.cashShift.findMany({ where: { clinicId: s.clinicId, status: "OPEN" }, select: { id: true, registerId: true, holderId: true, openedAt: true } });
  return registers.map((r) => ({ id: r.id, name: r.name, openShift: open.find((o) => o.registerId === r.id) ?? null }));
}

export async function createRegister(s: CashSession, rawName: string) {
  if (!isAdmin(s)) throw new Error("Acceso denegado.");
  const clean = rawName.trim().slice(0, 60);
  if (!clean) throw new CashError("Escribe el nombre de la caja.");
  try {
    const r = await prisma.cashRegister.create({ data: { clinicId: s.clinicId, name: clean } });
    await AuditService.log("cash.register.create", s.userId, `register=${r.id}`);
    return { id: r.id, name: r.name };
  } catch {
    throw new CashError("Ya existe una caja con ese nombre.", "CONFLICT");
  }
}

/** Turno abierto donde opera la persona: el que tiene a cargo o, si hay una sola caja abierta, esa. */
export async function myOpenShift(s: CashSession) {
  // La caja automática «Pagos en línea» no es de nadie: no se ofrece a las personas.
  const open = await prisma.cashShift.findMany({ where: { clinicId: s.clinicId, status: "OPEN", register: { kind: "MANUAL" } }, orderBy: { openedAt: "asc" } });
  return open.find((o) => o.holderId === s.userId) ?? (open.length === 1 ? open[0] : null);
}

async function openShiftOrThrow(s: CashSession, shiftId?: string | null) {
  const shift = shiftId ? await prisma.cashShift.findFirst({ where: { id: shiftId, clinicId: s.clinicId } }) : await myOpenShift(s);
  if (!shift || shift.status !== "OPEN") throw new CashError("No hay una caja abierta. Abre la caja para registrar movimientos.", "NO_SHIFT");
  return shift;
}

export async function openShift(s: CashSession, input: { registerId: string; openingAmount: number }) {
  requireCaja(s);
  const amount = int(input.openingAmount);
  if (!Number.isFinite(amount) || amount < 0) throw new CashError("El monto inicial no es válido.");
  const register = await prisma.cashRegister.findFirst({ where: { id: input.registerId, clinicId: s.clinicId, active: true, kind: "MANUAL" } });
  if (!register) throw new CashError("Caja no encontrada.", "NOT_FOUND");
  const shift = await prisma.$transaction(async (tx) => {
    const existing = await tx.cashShift.findFirst({ where: { registerId: register.id, status: "OPEN" } });
    if (existing) throw new CashError("Esa caja ya está abierta.", "CONFLICT");
    return tx.cashShift.create({ data: { clinicId: s.clinicId, registerId: register.id, openedById: s.userId, holderId: s.userId, openingAmount: amount } });
  });
  await AuditService.log("cash.shift.open", s.userId, `shift=${shift.id} register=${register.id} opening=${amount}`);
  await publish(s.clinicId, "cash", shift.id);
  return shift;
}

export async function handoverShift(s: CashSession, input: { shiftId: string; toUserId: string; countedCash: number; note?: string | null }) {
  requireCaja(s);
  const shift = await openShiftOrThrow(s, input.shiftId);
  if (shift.holderId !== s.userId && !isAdmin(s)) throw new CashError("Solo quien tiene la caja a cargo puede entregarla.");
  const counted = int(input.countedCash);
  if (!Number.isFinite(counted) || counted < 0) throw new CashError("Escribe el efectivo contado al entregar la caja.");
  const to = await prisma.clinicMembership.findFirst({ where: { userId: input.toUserId, clinicId: s.clinicId, status: "ACTIVE" }, select: { user: { select: { id: true, role: true, permissions: true } } } });
  if (!to || !canUseCaja({ role: to.user.role, permissions: to.user.permissions })) throw new CashError("Esa persona no puede operar la caja en esta sede.");
  const expected = (await expectedByMethod(shift.id, shift.openingAmount)).CASH ?? 0;
  await prisma.$transaction([
    prisma.cashShiftHandover.create({ data: { shiftId: shift.id, fromUserId: shift.holderId, toUserId: to.user.id, countedCash: counted, note: input.note?.trim() || null } }),
    prisma.cashShift.update({ where: { id: shift.id }, data: { holderId: to.user.id } }),
  ]);
  await AuditService.log("cash.shift.handover", s.userId, `shift=${shift.id} to=${to.user.id} counted=${counted} expected=${expected}`);
  if (counted !== expected) await alertAdmins(s, "Diferencia al entregar la caja", `Efectivo esperado ${expected}, contado ${counted} (diferencia ${counted - expected}).`);
  await publish(s.clinicId, "cash", shift.id);
}

/** Lo que debería haber por medio de pago en un turno. */
export async function expectedByMethod(shiftId: string, openingAmount: number) {
  const [payments, entries, refunds] = await Promise.all([
    prisma.salePayment.groupBy({ by: ["method"], where: { shiftId, status: { not: "VOIDED" } }, _sum: { amount: true } }),
    prisma.cashEntry.groupBy({ by: ["method", "type"], where: { shiftId, voidedAt: null }, _sum: { amount: true } }),
    prisma.refund.groupBy({ by: ["method"], where: { shiftId }, _sum: { amount: true } }),
  ]);
  const out: Record<string, number> = { CASH: openingAmount };
  for (const p of payments) out[p.method] = (out[p.method] ?? 0) + (p._sum.amount ?? 0);
  for (const e of entries) out[e.method] = (out[e.method] ?? 0) + (e.type === "INCOME" ? 1 : -1) * (e._sum.amount ?? 0);
  for (const r of refunds) out[r.method] = (out[r.method] ?? 0) - (r._sum.amount ?? 0);
  return out;
}

export async function closeShift(
  s: CashSession,
  input: { shiftId: string; counted: Record<string, number>; denominations?: Record<string, number> | null; comment?: string | null },
) {
  requireCaja(s);
  const shift = await openShiftOrThrow(s, input.shiftId);
  if (shift.holderId !== s.userId && !isAdmin(s)) throw new CashError("Solo quien tiene la caja a cargo (o un Administrador) puede cerrarla.");
  const pendingPos = await prisma.posTransaction.count({ where: { shiftId: shift.id, status: "PENDING" } });
  if (pendingPos) throw new CashError("Hay un cobro esperando respuesta de la máquina. Espera a que termine o cancélalo antes de cerrar.", "CONFLICT");

  const expected = await expectedByMethod(shift.id, shift.openingAmount);
  const methods = Array.from(new Set([...Object.keys(expected), ...Object.keys(input.counted ?? {})]));
  const counts = methods.map((method) => {
    const exp = expected[method] ?? 0;
    const raw = input.counted?.[method];
    const counted = raw === undefined || raw === null ? NaN : int(raw);
    // Un medio sin billetes puede quedar en negativo (se devolvió más de lo que entró ese turno).
    const floor = method === "CASH" ? 0 : Math.min(0, exp);
    if (!Number.isFinite(counted) || counted < floor) throw new CashError(`Falta lo contado en ${METHOD_LABEL[method as Method] ?? method}.`);
    return { method, expected: exp, counted, difference: counted - exp };
  });
  const expectedTotal = counts.reduce((a, c) => a + c.expected, 0);
  const countedTotal = counts.reduce((a, c) => a + c.counted, 0);
  const difference = countedTotal - expectedTotal;
  const hasDifference = counts.some((c) => c.difference !== 0);
  const comment = input.comment?.trim() || null;
  if (hasDifference && !comment) throw new CashError("Hay una diferencia en el arqueo: escribe un comentario que la explique.");

  const closed = await prisma.cashShift.update({
    where: { id: shift.id },
    data: {
      status: "CLOSED",
      closedById: s.userId,
      closedAt: new Date(),
      expectedTotal,
      countedTotal,
      difference,
      closeComment: comment,
      counts: { byMethod: counts, denominations: input.denominations ?? null } as Prisma.InputJsonValue,
    },
  });
  await AuditService.log("cash.shift.close", s.userId, `shift=${shift.id} expected=${expectedTotal} counted=${countedTotal} diff=${difference}`);
  if (hasDifference) {
    await alertAdmins(s, difference < 0 ? "Faltante en el cierre de caja" : "Diferencia en el cierre de caja", `Esperado ${expectedTotal}, contado ${countedTotal} (diferencia ${difference}). Comentario: ${comment}`);
  }
  await publish(s.clinicId, "cash", shift.id);
  return closed;
}

// ---------------------------------------------------------------------------
// Cobros
// ---------------------------------------------------------------------------

export type DiscountInput = { kind: "PERCENT" | "AMOUNT"; value: number; reason: string; presetId?: string | null };
export type SaleItemInput = { treatmentId?: string | null; description?: string | null; quantity?: number; unitPrice?: number | null; doctorId?: string | null; discount?: DiscountInput | null; budgetItemId?: string | null };
export type PaymentInput = { method: Method; amount: number; received?: number | null; reference?: string | null; attachmentUrl?: string | null; externalMachine?: string | null; authCode?: string | null; last4?: string | null };
export type SaleInput = {
  patientId?: string | null;
  appointmentId?: string | null;
  doctorId?: string | null;
  items: SaleItemInput[];
  discount?: DiscountInput | null;
  insurance?: { provider: string; bonoNumber?: string | null; bonoAmount?: number | null; copago?: number | null } | null;
  /** GC05: convenio del paciente. La parte de la entidad queda como cuenta por cobrar. */
  agreementId?: string | null;
  notes?: string | null;
  authorization?: Authorization;
};

const discountOf = (base: number, d: DiscountInput | null | undefined) => {
  if (!d) return 0;
  const value = int(d.value);
  if (!Number.isFinite(value) || value <= 0) throw new CashError("El descuento no es válido.");
  if (!d.reason?.trim()) throw new CashError("Escribe el motivo del descuento.");
  if (d.kind === "PERCENT") {
    if (value > 100) throw new CashError("El descuento no puede superar el 100 %.");
    return Math.round((base * value) / 100);
  }
  if (value > base) throw new CashError("El descuento no puede ser mayor que el monto.");
  return value;
};

export async function createSale(s: CashSession, input: SaleInput) {
  requireCaja(s);
  if (!input.items?.length) throw new CashError("Agrega al menos un ítem al cobro.");
  if (input.items.length > 40) throw new CashError("Demasiados ítems en un solo cobro.");

  const [appointment, patient] = await Promise.all([
    input.appointmentId
      ? prisma.appointment.findFirst({ where: { id: input.appointmentId, clinicId: s.clinicId }, select: { id: true, patientId: true, doctorId: true } })
      : null,
    input.patientId ? prisma.patient.findFirst({ where: { id: input.patientId, clinicId: s.clinicId }, select: { id: true } }) : null,
  ]);
  if (input.appointmentId && !appointment) throw new CashError("Cita no encontrada.", "NOT_FOUND");
  if (input.patientId && !patient) throw new CashError("Paciente no encontrado.", "NOT_FOUND");
  const patientId = appointment?.patientId ?? patient?.id ?? null;
  const saleDoctorId = input.doctorId ?? appointment?.doctorId ?? null;

  const treatmentIds = Array.from(new Set(input.items.map((i) => i.treatmentId).filter((x): x is string => Boolean(x))));
  const treatments = treatmentIds.length ? await prisma.treatment.findMany({ where: { id: { in: treatmentIds }, clinicId: s.clinicId }, select: { id: true, name: true, price: true } }) : [];
  const tById = new Map(treatments.map((t) => [t.id, t]));
  const doctorIds = Array.from(new Set([saleDoctorId, ...input.items.map((i) => i.doctorId)].filter((x): x is string => Boolean(x))));
  if (doctorIds.length) {
    const members = await prisma.clinicMembership.count({ where: { clinicId: s.clinicId, userId: { in: doctorIds }, status: "ACTIVE" } });
    if (members !== doctorIds.length) throw new CashError("Un profesional del cobro no es de esta sede.");
  }
  const rules = doctorIds.length ? await prisma.commissionRule.findMany({ where: { clinicId: s.clinicId, doctorId: { in: doctorIds } } }) : [];

  // GC05: convenio del paciente vigente hoy, con sus tarifas del día (el precio del convenio manda sobre el de lista).
  const today = chileDateString(new Date());
  let agreement: Awaited<ReturnType<typeof checkoutAgreements>>[number] | null = null;
  if (input.agreementId) {
    if (!patientId) throw new CashError("El convenio se aplica a un paciente: elige al paciente primero.");
    await requireFeature(s.clinicId, "agreements");
    agreement = (await checkoutAgreements(s.clinicId, patientId, today)).find((a) => a.id === input.agreementId) ?? null;
    if (!agreement) throw new CashError("El paciente no tiene ese convenio vigente. Revísalo en su ficha.", "NOT_FOUND");
  }
  const tariffs: TariffLike[] = agreement?.tariffs ?? [];

  const itemDiscounts: Array<{ index: number; d: DiscountInput; amount: number }> = [];
  const items = input.items.map((raw, index) => {
    const t = raw.treatmentId ? tById.get(raw.treatmentId) : null;
    if (raw.treatmentId && !t) throw new CashError("Una prestación del cobro no existe en esta sede.", "NOT_FOUND");
    const description = (raw.description?.trim() || t?.name || "").slice(0, 200);
    if (!description) throw new CashError("Cada ítem necesita una descripción.");
    const quantity = raw.quantity === undefined ? 1 : int(raw.quantity);
    const tariff = agreement && t ? pickTariff(tariffs, t.id, today) : null;
    const unitPrice = tariff?.price != null ? tariff.price : raw.unitPrice === undefined || raw.unitPrice === null ? Math.round(Number(t?.price ?? NaN)) : int(raw.unitPrice);
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) throw new CashError("La cantidad de un ítem no es válida.");
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new CashError("El precio de un ítem no es válido.");
    const gross = quantity * unitPrice;
    const discountAmount = discountOf(gross, raw.discount);
    if (raw.discount) itemDiscounts.push({ index, d: raw.discount, amount: discountAmount });
    const total = gross - discountAmount;
    const doctorId = raw.doctorId ?? saleDoctorId;
    // GC03: la regla más específica (convenio + prestación → convenio → prestación → general).
    const rule = pickCommissionRule(rules, { doctorId, treatmentId: t?.id ?? null, agreementId: agreement?.id ?? null });
    const commissionAmount = commissionFor(rule, total, quantity);
    return { treatmentId: t?.id ?? null, description, quantity, unitPrice, gross, discountAmount, total, doctorId, commissionAmount, budgetItemId: raw.budgetItemId ?? null };
  });

  const subtotal = items.reduce((a, i) => a + i.gross, 0);
  const afterItems = items.reduce((a, i) => a + i.total, 0);
  const globalDiscount = discountOf(afterItems, input.discount);
  const discountTotal = subtotal - afterItems + globalDiscount;
  const total = afterItems - globalDiscount;
  if (total < 0) throw new CashError("El total no puede ser negativo.");

  // GC05: parte de la entidad por línea (con el mismo cálculo que ve la caja) y lo que queda para el paciente.
  const coverage = agreement
    ? saleCoverage(items.map((i) => ({ treatmentId: i.treatmentId, listPrice: i.unitPrice, quantity: i.quantity, discountAmount: i.discountAmount })), tariffs, today, globalDiscount)
    : null;
  const agreementAmount = coverage?.agreement ?? 0;
  const patientTotal = total - agreementAmount;

  // Tope de descuento del cargo: sobre el tope, autoriza un Administrador.
  let authorizedById: string | null = null;
  if (discountTotal > 0) {
    const { discountLimitPercent } = await cashSettings(s.clinicId);
    const percent = subtotal > 0 ? (discountTotal / subtotal) * 100 : 0;
    if (!isAdmin(s) && percent > discountLimitPercent + 1e-9) {
      authorizedById = await authorize(s, input.authorization, `discount ${percent.toFixed(1)}%`);
      await alertAdmins(s, "Descuento sobre el tope", `Se aplicó un descuento de ${percent.toFixed(1)} % (tope ${discountLimitPercent} %).`);
    }
  }

  const insurance = input.insurance?.provider?.trim()
    ? { provider: input.insurance.provider.trim().slice(0, 60), bonoNumber: input.insurance.bonoNumber?.trim() || null, bonoAmount: int(input.insurance.bonoAmount ?? 0) || 0, copago: int(input.insurance.copago ?? 0) || 0 }
    : null;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const sale = await prisma.$transaction(async (tx) => {
        const last = await tx.sale.aggregate({ where: { clinicId: s.clinicId }, _max: { number: true } });
        const created = await tx.sale.create({
          data: {
            clinicId: s.clinicId,
            number: (last._max.number ?? 0) + 1,
            kind: appointment ? "APPOINTMENT" : patientId ? "PATIENT" : "FREE",
            patientId,
            appointmentId: appointment?.id ?? null,
            doctorId: saleDoctorId,
            subtotal,
            discountTotal,
            total,
            balance: patientTotal,
            status: patientTotal === 0 ? "PAID" : "OPEN",
            insurance: insurance ?? Prisma.DbNull,
            agreementId: agreement?.id ?? null,
            agreementAmount,
            notes: input.notes?.trim().slice(0, 500) || null,
            createdById: s.userId,
            authorizedById,
            items: { create: items.map((i) => ({ treatmentId: i.treatmentId, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, discountAmount: i.discountAmount, total: i.total, doctorId: i.doctorId, commissionAmount: i.commissionAmount, budgetItemId: i.budgetItemId })) },
          },
          include: { items: true },
        });
        if (coverage) {
          for (let index = 0; index < coverage.lines.length; index++) {
            const line = coverage.lines[index];
            const item = created.items[index];
            if (item && (line.agreement || line.tariffId)) await tx.saleItem.update({ where: { id: item.id }, data: { agreementAmount: line.agreement, agreementTariffId: line.tariffId } });
          }
        }
        if (agreement && agreementAmount > 0) {
          await tx.agreementReceivable.create({
            data: {
              clinicId: s.clinicId,
              agreementId: agreement.id,
              saleId: created.id,
              patientId,
              memberNumber: agreement.memberNumber,
              amount: agreementAmount,
              detail: coverage!.lines.map((l, i) => ({ description: items[i].description, quantity: items[i].quantity, unitPrice: l.unitPrice, total: l.total, agreement: l.agreement, patient: l.patient, tariffId: l.tariffId })),
              createdById: s.userId,
            },
          });
        }
        const discounts: Prisma.SaleDiscountCreateManyInput[] = itemDiscounts.map(({ index, d, amount }) => ({
          saleId: created.id,
          itemId: created.items[index]?.id ?? null,
          kind: d.kind,
          value: int(d.value),
          amount,
          reason: d.reason.trim().slice(0, 200),
          presetId: d.presetId ?? null,
          authorizedById,
          createdById: s.userId,
        }));
        if (input.discount && globalDiscount > 0) {
          discounts.push({ saleId: created.id, itemId: null, kind: input.discount.kind, value: int(input.discount.value), amount: globalDiscount, reason: input.discount.reason.trim().slice(0, 200), presetId: input.discount.presetId ?? null, authorizedById, createdById: s.userId });
        }
        if (discounts.length) await tx.saleDiscount.createMany({ data: discounts });
        return created;
      });
      await AuditService.log("cash.sale.create", s.userId, `sale=${sale.id} number=${sale.number} total=${total} discount=${discountTotal}${agreement ? ` agreement=${agreement.id} agreementAmount=${agreementAmount}` : ""}`);
      // Cubierto entero por el convenio: la cita queda pagada sin pasar por la caja.
      if (agreement && patientTotal === 0) await bridgeAppointment(sale, "PAID", "OTHER");
      return Object.assign(sale, { warnings: coverage?.warnings ?? [] });
    } catch (error) {
      // Dos cobros al mismo tiempo pueden pedir el mismo correlativo: se reintenta.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 3) continue;
      throw error;
    }
  }
  throw new CashError("No se pudo crear el cobro. Prueba de nuevo.");
}

/** Refleja el cobro en el modelo antiguo (agenda, reportes y liquidaciones leen de ahí). */
async function bridgeAppointment(sale: { clinicId: string; appointmentId: string | null; total: number; items: Array<{ treatmentId: string | null }> }, status: "PAID" | "PENDING", method?: string) {
  if (!sale.appointmentId) return;
  const treatmentId = sale.items.find((i) => i.treatmentId)?.treatmentId;
  if (!treatmentId || sale.total <= 0) return;
  const legacy = method === "CASH" || method === "DEBIT" || method === "CREDIT" || method === "TRANSFER" ? method : "OTHER";
  try {
    await AppointmentsService.updatePayment(sale.appointmentId, { clinicId: sale.clinicId, treatmentId, status, amount: sale.total, method: status === "PAID" ? legacy : undefined, notes: null });
  } catch (error) {
    console.error("[caja] no se pudo reflejar el cobro en la cita:", error instanceof Error ? error.message : error);
  }
}

/**
 * Registra uno o varios pagos de un cobro (pago mixto, parcial o abono a una deuda).
 * `tx` opcional: el POS lo llama dentro de su propia transacción para no duplicar.
 */
export async function addPayments(s: CashSession, input: { saleId: string; shiftId?: string | null; payments: Array<PaymentInput & { posTransactionId?: string | null }> }, opts: { skipShiftCheck?: boolean } = {}) {
  if (!opts.skipShiftCheck) requireCaja(s);
  if (!input.payments?.length) throw new CashError("Agrega al menos un pago.");
  const shift = opts.skipShiftCheck && input.shiftId ? await prisma.cashShift.findFirst({ where: { id: input.shiftId, clinicId: s.clinicId } }) : await openShiftOrThrow(s, input.shiftId);
  if (!shift) throw new CashError("No hay una caja abierta.", "NO_SHIFT");

  const clean = input.payments.map((p) => {
    if (!METHODS.includes(p.method)) throw new CashError("Medio de pago no válido.");
    const amount = int(p.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new CashError("El monto de un pago no es válido.");
    let received: number | null = null;
    let change: number | null = null;
    if (p.method === "CASH" && p.received !== undefined && p.received !== null) {
      received = int(p.received);
      if (!Number.isFinite(received) || received < amount) throw new CashError("Lo recibido en efectivo no alcanza para ese pago.");
      change = received - amount;
    }
    const reference = p.reference?.trim().slice(0, 80) || null;
    if (p.method === "TRANSFER" && !reference) throw new CashError("En una transferencia, escribe el número de operación.");
    const externalMachine = p.method === "EXTERNAL_CARD" ? p.externalMachine?.trim().slice(0, 60) || null : null;
    if (p.method === "EXTERNAL_CARD" && !externalMachine) throw new CashError("Elige la máquina con que se cobró.");
    const authCode = p.method === "EXTERNAL_CARD" ? p.authCode?.replace(/\s/g, "").slice(0, 20) || null : null;
    const last4 = p.method === "EXTERNAL_CARD" ? p.last4?.replace(/\D/g, "").slice(-4) || null : null;
    return { method: p.method, amount, received, change, reference, attachmentUrl: p.attachmentUrl?.trim() || null, posTransactionId: p.posTransactionId ?? null, externalMachine, authCode, last4 };
  });
  const paying = clean.reduce((a, p) => a + p.amount, 0);

  const sale = await prisma.$transaction(async (tx) => {
    // Bloqueo de la fila: dos pagos simultáneos no pueden pasarse del saldo.
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${input.saleId} FOR UPDATE`;
    const current = await tx.sale.findFirst({ where: { id: input.saleId, clinicId: s.clinicId }, include: { items: { select: { treatmentId: true } } } });
    if (!current) throw new CashError("Cobro no encontrado.", "NOT_FOUND");
    if (current.status === "VOIDED" || current.status === "REFUNDED") throw new CashError("Este cobro está anulado o devuelto.", "CONFLICT");
    if (paying > current.balance) throw new CashError(`Los pagos (${paying}) superan el saldo pendiente (${current.balance}).`);
    await tx.salePayment.createMany({ data: clean.map((p) => ({ ...p, clinicId: s.clinicId, saleId: current.id, shiftId: shift.id, createdById: s.userId })) });
    const paidTotal = current.paidTotal + paying;
    const balance = current.total - current.agreementAmount - paidTotal;
    return tx.sale.update({ where: { id: current.id }, data: { paidTotal, balance, status: balance === 0 ? "PAID" : "PARTIAL" }, include: { items: { select: { treatmentId: true } } } });
  });

  await AuditService.log("cash.sale.payment", s.userId, `sale=${sale.id} shift=${shift.id} amount=${paying} methods=${clean.map((p) => p.method).join("+")} balance=${sale.balance}`);
  if (sale.status === "PAID") await bridgeAppointment(sale, "PAID", clean.length === 1 ? clean[0].method : "OTHER");
  await publish(s.clinicId, "cash", sale.id);
  return { sale, change: clean.reduce((a, p) => a + (p.change ?? 0), 0) };
}

export async function voidSale(s: CashSession, input: { saleId: string; reason: string; authorization?: Authorization }) {
  requireCaja(s);
  const reason = input.reason?.trim();
  if (!reason) throw new CashError("Escribe el motivo de la anulación.");
  const sale = await prisma.sale.findFirst({ where: { id: input.saleId, clinicId: s.clinicId }, include: { payments: { include: { shift: { select: { status: true } } } }, items: { select: { treatmentId: true } } } });
  if (!sale) throw new CashError("Cobro no encontrado.", "NOT_FOUND");
  if (sale.status === "VOIDED") throw new CashError("Este cobro ya está anulado.", "CONFLICT");
  const live = sale.payments.filter((p) => p.status === "APPROVED");
  if (live.some((p) => p.shift.status !== "OPEN")) throw new CashError("Tiene pagos de una caja ya cerrada: no se puede anular. Registra una devolución.", "CONFLICT");
  if (live.some((p) => p.posTransactionId)) throw new CashError("Tiene un pago con tarjeta en la máquina: primero anula ese pago en el POS (reversa).", "CONFLICT");
  const receivable = await prisma.agreementReceivable.findUnique({ where: { saleId: sale.id }, select: { status: true } });
  if (receivable && (receivable.status === "INVOICED" || receivable.status === "PAID"))
    throw new CashError("La parte del convenio ya está facturada o pagada: en Reportes › Convenios vuélvela a «por facturar» antes de anular.", "CONFLICT");
  const authorizedById = await authorize(s, input.authorization, `void sale=${sale.id}`);
  await prisma.$transaction([
    prisma.agreementReceivable.updateMany({ where: { saleId: sale.id, status: "PENDING" }, data: { status: "VOIDED", updatedById: s.userId } }),
    prisma.salePayment.updateMany({ where: { saleId: sale.id, status: "APPROVED" }, data: { status: "VOIDED" } }),
    prisma.sale.update({ where: { id: sale.id }, data: { status: "VOIDED", voidedAt: new Date(), voidedById: s.userId, voidReason: reason.slice(0, 300), authorizedById, paidTotal: 0, balance: 0 } }),
  ]);
  await AuditService.log("cash.sale.void", s.userId, `sale=${sale.id} total=${sale.total} paid=${sale.paidTotal} authorizedBy=${authorizedById}`);
  await bridgeAppointment(sale, "PENDING");
  await alertAdmins(s, "Cobro anulado", `Se anuló el cobro N.º ${sale.number} por ${sale.total}. Motivo: ${reason}`);
  await publish(s.clinicId, "cash", sale.id);
}

export async function refundSale(s: CashSession, input: { saleId: string; amount: number; method: Method; reason: string; shiftId?: string | null; authorization?: Authorization }) {
  requireCaja(s);
  const amount = int(input.amount);
  const reason = input.reason?.trim();
  if (!Number.isFinite(amount) || amount <= 0) throw new CashError("El monto a devolver no es válido.");
  if (!reason) throw new CashError("Escribe el motivo de la devolución.");
  if (!METHODS.includes(input.method)) throw new CashError("Medio de pago no válido.");
  const shift = await openShiftOrThrow(s, input.shiftId);
  const authorizedById = await authorize(s, input.authorization, `refund sale=${input.saleId}`);
  const sale = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${input.saleId} FOR UPDATE`;
    const current = await tx.sale.findFirst({ where: { id: input.saleId, clinicId: s.clinicId }, include: { refunds: { select: { amount: true } } } });
    if (!current) throw new CashError("Cobro no encontrado.", "NOT_FOUND");
    if (current.status === "VOIDED") throw new CashError("Este cobro está anulado.", "CONFLICT");
    const refunded = current.refunds.reduce((a, r) => a + r.amount, 0);
    if (amount > current.paidTotal - refunded) throw new CashError("No se puede devolver más de lo que se pagó.");
    await tx.refund.create({ data: { clinicId: s.clinicId, saleId: current.id, shiftId: shift.id, amount, method: input.method, reason: reason.slice(0, 300), authorizedById, createdById: s.userId } });
    return tx.sale.update({ where: { id: current.id }, data: { status: refunded + amount >= current.paidTotal ? "REFUNDED" : current.status } });
  });
  await AuditService.log("cash.sale.refund", s.userId, `sale=${sale.id} amount=${amount} method=${input.method} authorizedBy=${authorizedById}`);
  await alertAdmins(s, "Devolución registrada", `Devolución de ${amount} del cobro N.º ${sale.number}. Motivo: ${reason}`);
  await publish(s.clinicId, "cash", sale.id);
  return sale;
}

// ---------------------------------------------------------------------------
// Egresos, retiros e ingresos sueltos
// ---------------------------------------------------------------------------

export async function addEntry(s: CashSession, input: { type: "EXPENSE" | "WITHDRAWAL" | "INCOME"; amount: number; method?: Method; description: string; categoryId?: string | null; attachmentUrl?: string | null; shiftId?: string | null; /** GC02: gasto por pagar que se paga con este egreso (si no viene, el egreso crea su propio gasto pagado). */ expenseId?: string | null }) {
  requireCaja(s);
  const amount = int(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new CashError("El monto no es válido.");
  const description = input.description?.trim();
  if (!description) throw new CashError("Escribe en qué se usó o de dónde viene.");
  const method = input.method ?? "CASH";
  if (!METHODS.includes(method)) throw new CashError("Medio de pago no válido.");
  const shift = await openShiftOrThrow(s, input.shiftId);
  if (input.categoryId) {
    const cat = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, clinicId: s.clinicId, active: true } });
    if (!cat) throw new CashError("Categoría no encontrada.", "NOT_FOUND");
  }
  if (input.type !== "INCOME" && method === "CASH") {
    const cash = (await expectedByMethod(shift.id, shift.openingAmount)).CASH ?? 0;
    if (amount > cash) throw new CashError(`En la caja hay ${cash} en efectivo: no alcanza para ese ${input.type === "WITHDRAWAL" ? "retiro" : "egreso"}.`);
  }
  // GC02: todo egreso del turno queda también como gasto pagado, ligado a este movimiento.
  const entry = await prisma.$transaction(async (tx) => {
    const created = await tx.cashEntry.create({
      data: { clinicId: s.clinicId, shiftId: shift.id, type: input.type, amount, method, description: description.slice(0, 200), categoryId: input.categoryId ?? null, attachmentUrl: input.attachmentUrl?.trim() || null, createdById: s.userId },
    });
    if (input.type !== "EXPENSE") return created;
    const paid = { status: "PAID", paidDate: chileDateString(created.createdAt), method: method === "BONO" ? "OTHER" : method, cashEntryId: created.id, updatedById: s.userId };
    if (input.expenseId) {
      const moved = await tx.expense.updateMany({ where: { id: input.expenseId, clinicId: s.clinicId, status: "PENDING", amount }, data: paid });
      if (!moved.count) throw new CashError("El gasto ya no está por pagar o su monto cambió.", "CONFLICT");
    } else {
      await tx.expense.create({
        data: { ...paid, clinicId: s.clinicId, categoryId: input.categoryId ?? null, description: description.slice(0, 200), amount, date: chileDateString(created.createdAt), createdById: s.userId },
      });
    }
    return created;
  });
  await AuditService.log(`cash.entry.${input.type.toLowerCase()}`, s.userId, `entry=${entry.id} shift=${shift.id} amount=${amount} method=${method}`);
  await publish(s.clinicId, "cash", entry.id);
  return entry;
}

const DEFAULT_CATEGORIES = ["Insumos", "Aseo", "Movilización", "Colación", "Pago a proveedor", "Otros"];

export async function listCategories(s: CashSession) {
  requireCaja(s);
  let rows = await prisma.expenseCategory.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { name: "asc" } });
  if (!rows.length) {
    await prisma.expenseCategory.createMany({ data: DEFAULT_CATEGORIES.map((n) => ({ clinicId: s.clinicId, name: n })), skipDuplicates: true });
    rows = await prisma.expenseCategory.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { name: "asc" } });
  }
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export async function listPresets(s: CashSession) {
  requireCaja(s);
  const rows = await prisma.discountPreset.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { name: "asc" } });
  return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind as "PERCENT" | "AMOUNT", value: r.value, reason: r.reason }));
}

// ---------------------------------------------------------------------------
// Lecturas: turno, deudas y detalle
// ---------------------------------------------------------------------------

async function userNames(ids: Array<string | null | undefined>) {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
  return new Map(users.map((u) => [u.id, name(u.profile, u.email)]));
}

export async function shiftOverview(s: CashSession, shiftId?: string | null) {
  requireCaja(s);
  const shift = shiftId ? await prisma.cashShift.findFirst({ where: { id: shiftId, clinicId: s.clinicId }, include: { register: true, handovers: true } }) : null;
  const current = shift ?? (await (async () => {
    const mine = await myOpenShift(s);
    return mine ? prisma.cashShift.findUnique({ where: { id: mine.id }, include: { register: true, handovers: true } }) : null;
  })());
  const registers = await listRegisters(s);
  if (!current) return { shift: null, registers, settings: await cashSettings(s.clinicId) };

  const [payments, entries, refunds, expected] = await Promise.all([
    prisma.salePayment.findMany({ where: { shiftId: current.id }, orderBy: { createdAt: "desc" }, include: { sale: { select: { id: true, number: true, patientId: true, status: true } } } }),
    prisma.cashEntry.findMany({ where: { shiftId: current.id }, orderBy: { createdAt: "desc" }, include: { category: { select: { name: true } } } }),
    prisma.refund.findMany({ where: { shiftId: current.id }, orderBy: { createdAt: "desc" }, include: { sale: { select: { number: true } } } }),
    expectedByMethod(current.id, current.openingAmount),
  ]);
  const patientIds = Array.from(new Set(payments.map((p) => p.sale.patientId).filter((x): x is string => Boolean(x))));
  const patients = patientIds.length ? await prisma.patient.findMany({ where: { id: { in: patientIds }, clinicId: s.clinicId }, select: { id: true, firstName: true, lastName: true } }) : [];
  const pName = new Map(patients.map((p) => [p.id, name(p)]));
  const names = await userNames([current.openedById, current.holderId, current.closedById, ...payments.map((p) => p.createdById), ...entries.map((e) => e.createdById)]);

  const live = payments.filter((p) => p.status !== "VOIDED");
  const income = live.reduce((a, p) => a + p.amount, 0) + entries.filter((e) => e.type === "INCOME" && !e.voidedAt).reduce((a, e) => a + e.amount, 0);
  const expense = entries.filter((e) => e.type !== "INCOME" && !e.voidedAt).reduce((a, e) => a + e.amount, 0) + refunds.reduce((a, r) => a + r.amount, 0);

  const movements = [
    ...payments.map((p) => ({ id: p.id, kind: "PAYMENT" as const, at: p.createdAt.toISOString(), amount: p.amount, method: p.method, label: `Cobro N.º ${p.sale.number}${p.sale.patientId ? ` · ${pName.get(p.sale.patientId) ?? ""}` : ""}`, by: names.get(p.createdById) ?? "", voided: p.status === "VOIDED", saleId: p.sale.id })),
    ...entries.map((e) => ({ id: e.id, kind: e.type as "EXPENSE" | "WITHDRAWAL" | "INCOME", at: e.createdAt.toISOString(), amount: e.type === "INCOME" ? e.amount : -e.amount, method: e.method, label: `${e.category?.name ? `${e.category.name} · ` : ""}${e.description}`, by: names.get(e.createdById) ?? "", voided: Boolean(e.voidedAt), saleId: null })),
    ...refunds.map((r) => ({ id: r.id, kind: "REFUND" as const, at: r.createdAt.toISOString(), amount: -r.amount, method: r.method, label: `Devolución del cobro N.º ${r.sale.number} · ${r.reason}`, by: "", voided: false, saleId: r.saleId })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return {
    shift: {
      id: current.id,
      status: current.status,
      registerId: current.registerId,
      registerName: current.register.name,
      openedAt: current.openedAt.toISOString(),
      openedByName: names.get(current.openedById) ?? "",
      holderId: current.holderId,
      holderName: names.get(current.holderId) ?? "",
      openingAmount: current.openingAmount,
      closedAt: current.closedAt?.toISOString() ?? null,
      closedByName: current.closedById ? names.get(current.closedById) ?? "" : null,
      expectedTotal: current.expectedTotal,
      countedTotal: current.countedTotal,
      difference: current.difference,
      closeComment: current.closeComment,
      counts: current.counts,
      handovers: current.handovers.length,
      mine: current.holderId === s.userId,
    },
    totals: { income, expense, net: income - expense, sales: new Set(live.map((p) => p.sale.id)).size },
    expected,
    movements,
    registers,
    settings: await cashSettings(s.clinicId),
  };
}

export async function listDebts(s: CashSession) {
  requireCaja(s);
  const sales = await prisma.sale.findMany({ where: { clinicId: s.clinicId, balance: { gt: 0 }, status: { in: ["OPEN", "PARTIAL"] } }, orderBy: { createdAt: "asc" }, select: { id: true, number: true, patientId: true, total: true, balance: true, createdAt: true } });
  const ids = Array.from(new Set(sales.map((x) => x.patientId).filter((x): x is string => Boolean(x))));
  const patients = ids.length ? await prisma.patient.findMany({ where: { id: { in: ids }, clinicId: s.clinicId }, select: { id: true, firstName: true, lastName: true, phone: true } }) : [];
  const byId = new Map(patients.map((p) => [p.id, p]));
  const now = Date.now();
  return sales.map((x) => {
    const p = x.patientId ? byId.get(x.patientId) : null;
    return { saleId: x.id, number: x.number, patientId: x.patientId, patientName: p ? name(p) : "Venta sin paciente", phone: p?.phone ?? null, total: x.total, balance: x.balance, createdAt: x.createdAt.toISOString(), days: Math.floor((now - x.createdAt.getTime()) / 86400000) };
  });
}

export async function getSale(s: CashSession, saleId: string) {
  requireCaja(s);
  const sale = await prisma.sale.findFirst({ where: { id: saleId, clinicId: s.clinicId }, include: { items: true, payments: { orderBy: { createdAt: "asc" } }, discounts: true, refunds: true } });
  if (!sale) throw new CashError("Cobro no encontrado.", "NOT_FOUND");
  const patient = sale.patientId ? await prisma.patient.findFirst({ where: { id: sale.patientId, clinicId: s.clinicId }, select: { firstName: true, lastName: true } }) : null;
  return { ...sale, patientName: patient ? name(patient) : null, createdAt: sale.createdAt.toISOString() };
}

// ---------------------------------------------------------------------------
// Reportes
// ---------------------------------------------------------------------------

export async function cashReport(s: CashSession, from: Date, to: Date) {
  if (!isAdmin(s) && !s.permissions.includes("REPORTES") && !canUseCaja(s)) throw new Error("Acceso denegado.");
  const span = to.getTime() - from.getTime();
  const read = async (a: Date, b: Date) => {
    const [payments, sales, voids, refunds] = await Promise.all([
      prisma.salePayment.findMany({ where: { clinicId: s.clinicId, status: { not: "VOIDED" }, createdAt: { gte: a, lt: b } }, select: { amount: true, method: true, createdAt: true } }),
      prisma.sale.findMany({ where: { clinicId: s.clinicId, status: { not: "VOIDED" }, createdAt: { gte: a, lt: b } }, select: { total: true, discountTotal: true, doctorId: true, items: { select: { description: true, total: true, quantity: true, doctorId: true, commissionAmount: true } } } }),
      prisma.sale.count({ where: { clinicId: s.clinicId, status: "VOIDED", voidedAt: { gte: a, lt: b } } }),
      prisma.refund.aggregate({ where: { clinicId: s.clinicId, createdAt: { gte: a, lt: b } }, _sum: { amount: true } }),
    ]);
    const collected = payments.reduce((x, p) => x + p.amount, 0);
    const sold = sales.reduce((x, v) => x + v.total, 0);
    return { payments, sales, voids, refunded: refunds._sum.amount ?? 0, collected, sold, discounts: sales.reduce((x, v) => x + v.discountTotal, 0), ticket: sales.length ? Math.round(sold / sales.length) : 0 };
  };
  const [cur, prev] = await Promise.all([read(from, to), read(new Date(from.getTime() - span), from)]);

  const group = <T,>(rows: T[], key: (r: T) => string, value: (r: T) => number) => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(key(r), (m.get(key(r)) ?? 0) + value(r)));
    return Array.from(m, ([k, v]) => ({ key: k, value: v })).sort((a, b) => b.value - a.value);
  };
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" });
  const items = cur.sales.flatMap((v) => v.items.map((i) => ({ ...i, doctorId: i.doctorId ?? v.doctorId })));
  const names = await userNames(items.map((i) => i.doctorId));
  return {
    totals: { collected: cur.collected, sold: cur.sold, discounts: cur.discounts, ticket: cur.ticket, sales: cur.sales.length, voids: cur.voids, refunded: cur.refunded },
    previous: { collected: prev.collected, sold: prev.sold, discounts: prev.discounts, ticket: prev.ticket, sales: prev.sales.length, voids: prev.voids, refunded: prev.refunded },
    byDay: group(cur.payments, (p) => dayFmt.format(p.createdAt), (p) => p.amount).sort((a, b) => a.key.localeCompare(b.key)),
    byMethod: group(cur.payments, (p) => p.method, (p) => p.amount),
    byDoctor: group(items.filter((i) => i.doctorId), (i) => names.get(i.doctorId!) ?? "Profesional", (i) => i.total),
    commissions: group(items.filter((i) => i.doctorId && i.commissionAmount), (i) => names.get(i.doctorId!) ?? "Profesional", (i) => i.commissionAmount),
    topItems: group(items, (i) => i.description, (i) => i.total).slice(0, 10),
  };
}

// GC03: remuneraciones. Unitarias del cálculo de la liquidación (cobrado − clínica o comisiones, bonos y descuentos
// fijos o en %, anticipos, SII) y de la regla de comisión que aplica (convenio y prestación, convenio, prestación,
// general). Contra la base de desarrollo en MediGest Centro: la caja usa la regla del convenio, la liquidación suma las
// comisiones, los ajustes, aprobar congela, no se ajusta lo aprobado, reabrir, la boleta emitida cierra y el PDF.
// Crea sus propios usuarios, caja, convenio y paciente, y los borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import { chileDateString } from "../src/lib/chileTime";
import { adjustmentProblem, commissionFor, computeLiquidation, pickCommissionRule, type CommissionRuleLike } from "../src/lib/professional-payouts/liquidation";

test("liquidación por cobrado − clínica con bonos, descuentos y anticipos", () => {
  const l = computeLiquidation({
    grossAmount: 100000,
    commissionAmount: null,
    clinicPercentage: 30,
    siiPercentage: 15.25,
    adjustments: [
      { id: "b", kind: "BONUS", mode: "PERCENT", value: 1000 }, // 10 % de la base
      { id: "d", kind: "DEDUCTION", mode: "AMOUNT", value: 5000 },
      { id: "a", kind: "ADVANCE", mode: "AMOUNT", value: 20000 },
    ],
  });
  assert.equal(l.payMode, "SPLIT");
  assert.deepEqual([l.clinicRetentionAmount, l.commissionAmount, l.bonusAmount, l.deductionAmount], [30000, 70000, 7000, 5000]);
  assert.equal(l.invoiceAmount, 72000);
  assert.equal(l.siiRetentionAmount, 10980);
  assert.equal(l.liquidAmount, 61020);
  assert.equal(l.advanceAmount, 20000);
  assert.equal(l.payableAmount, 41020, "el anticipo baja lo que se paga, no la boleta");
  assert.deepEqual(
    l.lines.map((x) => [x.id, x.amount]),
    [
      ["b", 7000],
      ["d", 5000],
      ["a", 20000],
    ],
  );
});

test("liquidación por comisiones y bordes", () => {
  const c = computeLiquidation({ grossAmount: 100000, commissionAmount: 45000, clinicPercentage: 30, siiPercentage: 0, adjustments: [] });
  assert.deepEqual([c.payMode, c.clinicRetentionAmount, c.commissionAmount, c.invoiceAmount, c.payableAmount], ["COMMISSION", 55000, 45000, 45000, 45000]);
  const big = computeLiquidation({
    grossAmount: 10000,
    commissionAmount: 4000,
    clinicPercentage: 0,
    siiPercentage: 10,
    adjustments: [{ kind: "DEDUCTION", mode: "AMOUNT", value: 9000 }],
  });
  assert.equal(big.invoiceAmount, 0, "la boleta no queda negativa");
  const adv = computeLiquidation({
    grossAmount: 0,
    commissionAmount: null,
    clinicPercentage: 30,
    siiPercentage: 10,
    adjustments: [{ kind: "ADVANCE", mode: "AMOUNT", value: 3000 }],
  });
  assert.equal(adv.payableAmount, -3000, "anticipo sin atenciones: queda a favor de la sede");
  assert.match(adjustmentProblem({ kind: "BONUS", mode: "PERCENT", value: 10001 })!, /100 %/);
  assert.match(adjustmentProblem({ kind: "ADVANCE", mode: "PERCENT", value: 1000 })!, /monto fijo/);
  assert.match(adjustmentProblem({ kind: "BONUS", mode: "AMOUNT", value: 0 })!, /mayor que cero/);
  assert.equal(adjustmentProblem({ kind: "DEDUCTION", mode: "PERCENT", value: 250 }), null);
});

test("regla de comisión más específica", () => {
  const R = (id: string, treatmentId: string | null, agreementId: string | null, value = 10): CommissionRuleLike => ({
    id,
    doctorId: "doc",
    treatmentId,
    agreementId,
    kind: "PERCENT",
    value,
  });
  const rules = [R("general", null, null), R("trat", "t1", null), R("conv", null, "a1"), R("convTrat", "t1", "a1"), R("otro", null, null)];
  rules[4].doctorId = "otro";
  const pick = (treatmentId: string | null, agreementId: string | null, doctorId = "doc") =>
    pickCommissionRule(rules, { doctorId, treatmentId, agreementId })?.id ?? null;
  assert.equal(pick("t1", "a1"), "convTrat");
  assert.equal(pick("t2", "a1"), "conv");
  assert.equal(pick("t1", null), "trat");
  assert.equal(pick("t1", "a2"), "trat", "otro convenio: la de la prestación");
  assert.equal(pick(null, null), "general");
  assert.equal(pick("t1", null, "otro"), "otro");
  assert.equal(pickCommissionRule(rules, { doctorId: null, treatmentId: "t1", agreementId: null }), null);
  assert.equal(commissionFor({ kind: "PERCENT", value: 40 }, 50000, 1), 20000);
  assert.equal(commissionFor({ kind: "AMOUNT", value: 8000 }, 10000, 2), 10000, "con tope en el total");
  assert.equal(commissionFor(null, 10000, 1), 0);
});

// ---------- Integración ----------

const CENTRO = "seed_cm_clinic_centro";
const tag = `zzliq${Date.now().toString(36)}`;
type Sess = { userId: string; clinicId: string; role: string; permissions: string[] };
let admin: Sess;
let doctor: Sess;
let otherDoctor: Sess;
let sec: Sess;
let registerId = "";
let patientId = "";
let agreementId = "";
let dbOk = false;

before(async () => {
  dbOk = await prisma.payoutAdjustment
    .count()
    .then(() => true)
    .catch(() => false);
  if (!dbOk) return;
  const mk = async (email: string, role: "ADMIN" | "SECRETARY" | "DOCTOR", permissions: string[]) => {
    const u = await prisma.user.create({
      data: {
        email,
        role,
        permissions,
        status: "ACTIVE",
        passwordHash: await hashPassword("x-Clave-1"),
        clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
      },
    });
    return { userId: u.id, clinicId: CENTRO, role, permissions };
  };
  admin = await mk(`${tag}.admin@medigest.test`, "ADMIN", []);
  doctor = await mk(`${tag}.doc@medigest.test`, "DOCTOR", []);
  otherDoctor = await mk(`${tag}.doc2@medigest.test`, "DOCTOR", []);
  sec = await mk(`${tag}.sec@medigest.test`, "SECRETARY", ["AGENDA", "CAJA"]);
  registerId = (await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja ${tag}` } })).id;
  const r = Math.floor(Math.random() * 1e8);
  patientId = (
    await prisma.patient.create({ data: { clinicId: CENTRO, firstName: "Liquidación", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KL${tag}` } })
  ).id;
});

after(async () => {
  if (dbOk && admin) {
    const users = [admin.userId, doctor.userId, otherDoctor.userId, sec.userId];
    const sales = await prisma.sale.findMany({ where: { createdById: { in: users } }, select: { id: true } });
    const ids = sales.map((s) => s.id);
    await prisma.agreementReceivable.deleteMany({ where: { saleId: { in: ids } } });
    await prisma.sale.deleteMany({ where: { id: { in: ids } } });
    await prisma.payoutAdjustment.deleteMany({ where: { doctorId: { in: users } } });
    await prisma.professionalInvoice.deleteMany({ where: { doctorId: { in: users } } });
    await prisma.commissionRule.deleteMany({ where: { doctorId: { in: users } } });
    await prisma.patientAgreement.deleteMany({ where: { patientId } });
    if (agreementId) await prisma.agreement.deleteMany({ where: { id: agreementId } });
    await prisma.patient.deleteMany({ where: { id: patientId } });
    await prisma.expense.deleteMany({ where: { createdById: { in: users } } });
    await prisma.cashEntry.deleteMany({ where: { shift: { registerId } } });
    await prisma.cashShift.deleteMany({ where: { registerId } });
    await prisma.cashRegister.deleteMany({ where: { id: registerId } });
    await prisma.internalAlert.deleteMany({ where: { createdById: { in: users } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { author: { in: users } }] } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  await prisma.$disconnect();
});

test("integración: comisión por convenio, ajustes, aprobar, reabrir, boleta y PDF", async (t) => {
  if (!dbOk) return t.skip("sin base de datos o sin la migración aplicada");
  const P = await import("../src/server/professional-payouts/PayrollService");
  const A = await import("../src/server/agreements/AgreementsService");
  const Cash = await import("../src/server/cash/CashService");
  const { ProfessionalInvoicesService } = await import("../src/server/professional-payouts/ProfessionalInvoicesService");
  const month = chileDateString(new Date()).slice(0, 7);

  // Permisos.
  await assert.rejects(() => P.getPayroll(sec, month), /Solo Administración/);
  await assert.rejects(() => P.saveCommissionRule(sec, { doctorId: doctor.userId, kind: "PERCENT", value: 40 }), /Solo Administración/);

  // Reglas: 40 % general; 20 % solo con el convenio.
  const ag = await A.createAgreement(admin, { name: `Isapre ${tag}`, kind: "ISAPRE" });
  agreementId = ag.id;
  await A.savePatientAgreement(admin, patientId, { agreementId: ag.id });
  await P.saveCommissionRule(admin, { doctorId: doctor.userId, kind: "PERCENT", value: 40 });
  await P.saveCommissionRule(admin, { doctorId: doctor.userId, agreementId: ag.id, kind: "PERCENT", value: 20 });
  await assert.rejects(() => P.saveCommissionRule(admin, { doctorId: doctor.userId, kind: "AMOUNT", value: 5000 }), /Ya hay una regla/);

  // La caja usa la regla que corresponde.
  await Cash.openShift(admin, { registerId, openingAmount: 0 });
  const s1 = await Cash.createSale(admin, { doctorId: doctor.userId, items: [{ description: `${tag} sesión`, unitPrice: 50000 }] });
  const s2 = await Cash.createSale(admin, {
    patientId,
    doctorId: doctor.userId,
    agreementId: ag.id,
    items: [{ description: `${tag} sesión convenio`, unitPrice: 30000 }],
  });
  const items = await prisma.saleItem.findMany({ where: { saleId: { in: [s1.id, s2.id] } }, select: { saleId: true, commissionAmount: true } });
  assert.equal(items.find((i) => i.saleId === s1.id)?.commissionAmount, 20000);
  assert.equal(items.find((i) => i.saleId === s2.id)?.commissionAmount, 6000, "regla del convenio");

  // Revisar: se liquida por comisiones.
  let payroll = await P.getPayroll(admin, month);
  let row = payroll.rows.find((r) => r.doctorId === doctor.userId)!;
  assert.equal(row.liquidation.payMode, "COMMISSION");
  assert.deepEqual([row.liquidation.grossAmount, row.liquidation.commissionAmount], [80000, 26000]);

  // Ajustar.
  await P.addAdjustment(admin, { doctorId: doctor.userId, month, kind: "BONUS", mode: "PERCENT", value: 1000, reason: "Meta del mes" });
  const ded = await P.addAdjustment(admin, { doctorId: doctor.userId, month, kind: "DEDUCTION", mode: "AMOUNT", value: 1000, reason: "Insumos" });
  await P.addAdjustment(admin, { doctorId: doctor.userId, month, kind: "ADVANCE", mode: "AMOUNT", value: 5000, reason: "Anticipo día 15" });
  await assert.rejects(() => P.addAdjustment(admin, { doctorId: doctor.userId, month, kind: "BONUS", mode: "AMOUNT", value: 100, reason: " " }), /motivo/);
  payroll = await P.getPayroll(admin, month);
  row = payroll.rows.find((r) => r.doctorId === doctor.userId)!;
  const sii = payroll.settings.siiPercentage;
  const invoiceAmount = 26000 + 2600 - 1000;
  const siiAmount = Math.round((invoiceAmount * sii) / 100);
  assert.deepEqual([row.liquidation.bonusAmount, row.liquidation.deductionAmount, row.liquidation.advanceAmount], [2600, 1000, 5000]);
  assert.equal(row.liquidation.invoiceAmount, invoiceAmount);
  assert.equal(row.liquidation.payableAmount, invoiceAmount - siiAmount - 5000);
  // Cada profesional ve lo suyo, con la misma cuenta que administración.
  const mine = (await P.myPayroll(doctor, month))!;
  assert.equal(mine.status, "OPEN");
  assert.deepEqual(mine.liquidation, row.liquidation);
  assert.deepEqual(mine.items.map((i) => i.grossAmount).sort(), [30000, 50000]);
  assert.equal((await P.myPayroll(otherDoctor, month))?.liquidation.grossAmount ?? 0, 0);

  // Aprobar congela; no se ajusta lo aprobado.
  const approved = await P.approve(admin, month, doctor.userId);
  assert.equal(approved.approved, true);
  await assert.rejects(() => P.approve(admin, month, doctor.userId), /ya está aprobada/);
  await assert.rejects(() => P.addAdjustment(admin, { doctorId: doctor.userId, month, kind: "BONUS", mode: "AMOUNT", value: 100, reason: "x" }), /reábrela/);
  await assert.rejects(() => P.voidAdjustment(admin, ded.id), /reábrela/);
  const inv = await prisma.professionalInvoice.findUniqueOrThrow({ where: { clinicId_doctorId_month: { clinicId: CENTRO, doctorId: doctor.userId, month } } });
  assert.equal(Number(inv.baseAmount), invoiceAmount);
  assert.equal(Number(inv.payableAmount), invoiceAmount - siiAmount - 5000);
  assert.equal(inv.payMode, "COMMISSION");
  // Un cobro nuevo no cambia lo aprobado.
  await Cash.createSale(admin, { doctorId: doctor.userId, items: [{ description: `${tag} extra`, unitPrice: 10000 }] });
  row = (await P.getPayroll(admin, month)).rows.find((r) => r.doctorId === doctor.userId)!;
  assert.equal(row.frozen!.invoiceAmount, invoiceAmount, "congelada");
  assert.equal(row.liquidation.commissionAmount, 30000, "lo vivo sí cambia");
  const mineApproved = (await P.myPayroll(doctor, month))!;
  assert.deepEqual([mineApproved.status, mineApproved.liquidation.invoiceAmount, mineApproved.sessionCount, mineApproved.items.length], ["APPROVED", invoiceAmount, 2, 0]);

  // Reabrir, anular el descuento y volver a aprobar.
  await P.reopen(admin, month, doctor.userId);
  await P.voidAdjustment(admin, ded.id);
  await P.approve(admin, month, doctor.userId);
  const doc = await P.liquidationDocument(doctor, inv.id);
  assert.equal(doc.adjustments.length, 2, "sin el descuento anulado");
  assert.equal(doc.liquidation.invoiceAmount, 30000 + 3000);
  await assert.rejects(() => P.liquidationDocument(otherDoctor, inv.id), /Solo Administración/);

  // Con la boleta emitida ya no se reabre.
  await ProfessionalInvoicesService.markIssued({ clinicId: CENTRO, id: inv.id, actorUserId: doctor.userId, canManage: false, canIssueDelegated: false, invoiceNumber: "123" });
  await assert.rejects(() => P.reopen(admin, month, doctor.userId), /emitida/);

  const logs = await prisma.auditLog.count({ where: { actorId: admin.userId, entityType: "payroll" } });
  assert.ok(logs >= 8, `historial de ajustes y aprobaciones (${logs})`);
});

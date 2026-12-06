// GC05: convenios. Unitarias del cálculo (copago, porcentaje, monto, tarifa general vs. específica, vigencias que se
// cruzan, descuentos) y, contra la base de desarrollo en MediGest Centro, el cobro con convenio: la venta se divide
// entre el paciente y la entidad (cuenta por cobrar), cambiar la tarifa no toca lo vendido y anular la cuenta.
// Crea sus propios usuarios, caja, convenio y paciente, y los borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import { chileDateString, addDaysToDateString } from "../src/lib/chileTime";
import { findOverlap, lineCoverage, pickTariff, saleCoverage, tariffProblem, type TariffLike } from "../src/lib/agreements/coverage";

const T = (over: Partial<TariffLike>): TariffLike => ({
  id: Math.random().toString(36).slice(2),
  treatmentId: null,
  price: null,
  coverageKind: "PERCENT",
  coverageValue: 0,
  copay: null,
  validFrom: "2026-01-01",
  validTo: null,
  ...over,
});

test("copago, porcentaje y monto por línea", () => {
  // Copago fijo: el paciente paga 5.000 por unidad y la entidad el resto.
  const copay = lineCoverage({ treatmentId: "t", listPrice: 30000, quantity: 2 }, T({ treatmentId: "t", copay: 5000 }));
  assert.deepEqual([copay.total, copay.agreement, copay.patient], [60000, 50000, 10000]);
  // Precio del convenio manda sobre el de lista.
  const pct = lineCoverage({ treatmentId: "t", listPrice: 30000, quantity: 1 }, T({ treatmentId: "t", price: 25000, coverageValue: 70 }));
  assert.deepEqual([pct.unitPrice, pct.agreement, pct.patient], [25000, 17500, 7500]);
  // Monto fijo por unidad, con tope en el precio.
  const amt = lineCoverage({ treatmentId: "t", listPrice: 8000, quantity: 3 }, T({ treatmentId: "t", coverageKind: "AMOUNT", coverageValue: 10000 }));
  assert.deepEqual([amt.agreement, amt.patient], [24000, 0]);
  // Copago mayor que el precio: la entidad no paga nada.
  assert.equal(lineCoverage({ treatmentId: "t", listPrice: 4000, quantity: 1 }, T({ treatmentId: "t", copay: 5000 })).agreement, 0);
  // Sin tarifa: precio de lista, todo el paciente y un aviso.
  const none = lineCoverage({ treatmentId: "t", listPrice: 12000, quantity: 1 }, null);
  assert.deepEqual([none.agreement, none.patient], [0, 12000]);
  assert.match(none.warning!, /Sin tarifa/);
  // Descuento de la sede: baja primero la parte del paciente.
  const disc = lineCoverage({ treatmentId: "t", listPrice: 30000, quantity: 1, discountAmount: 3000 }, T({ treatmentId: "t", copay: 5000 }));
  assert.deepEqual([disc.total, disc.agreement, disc.patient], [27000, 25000, 2000]);
  const big = lineCoverage({ treatmentId: "t", listPrice: 30000, quantity: 1, discountAmount: 8000 }, T({ treatmentId: "t", copay: 5000 }));
  assert.deepEqual([big.total, big.agreement, big.patient], [22000, 22000, 0]);
});

test("qué tarifa aplica: específica antes que general y por vigencia", () => {
  const general = T({ coverageValue: 50 });
  const old = T({ treatmentId: "k", copay: 3000, validFrom: "2026-01-01", validTo: "2026-06-30" });
  const current = T({ treatmentId: "k", copay: 4000, validFrom: "2026-07-01" });
  const ts = [general, old, current];
  assert.equal(pickTariff(ts, "k", "2026-03-10")?.id, old.id);
  assert.equal(pickTariff(ts, "k", "2026-08-10")?.id, current.id);
  assert.equal(pickTariff(ts, "otra", "2026-08-10")?.id, general.id, "sin tarifa propia usa la general");
  assert.equal(pickTariff([old], "k", "2026-08-10"), null, "vencida");
  assert.equal(pickTariff([{ ...current, active: false }], "k", "2026-08-10"), null, "desactivada");
});

test("vigencias que se cruzan y tarifas inválidas", () => {
  const a = T({ treatmentId: "k", validFrom: "2026-01-01", validTo: "2026-06-30", coverageValue: 50 });
  assert.ok(findOverlap([a], { ...T({ treatmentId: "k", validFrom: "2026-06-30", coverageValue: 60 }), id: null }), "se tocan el mismo día");
  assert.equal(findOverlap([a], { ...T({ treatmentId: "k", validFrom: "2026-07-01", coverageValue: 60 }), id: null }), null);
  assert.equal(findOverlap([a], { ...T({ treatmentId: null, validFrom: "2026-03-01", coverageValue: 60 }), id: null }), null, "otra prestación");
  assert.equal(findOverlap([a], { ...a }), null, "la misma tarifa al editarla");
  assert.match(tariffProblem(T({ coverageValue: 120 }))!, /100 %/);
  assert.match(tariffProblem(T({ validFrom: "2026-05-01", validTo: "2026-04-01", coverageValue: 10 }))!, /antes de empezar/);
  assert.match(tariffProblem(T({}))!, /cobertura o el copago/);
  assert.equal(tariffProblem(T({ copay: 0 })), null, "copago cero = la entidad paga todo");
});

test("cobro completo con descuento global", () => {
  const ts = [T({ treatmentId: "a", copay: 5000 }), T({ coverageValue: 50 })];
  const lines = [
    { treatmentId: "a", listPrice: 30000, quantity: 1 },
    { treatmentId: "b", listPrice: 10000, quantity: 1 },
    { treatmentId: null, listPrice: 2000, quantity: 1 },
  ];
  const c = saleCoverage(lines, ts, "2026-12-06");
  assert.deepEqual([c.total, c.agreement, c.patient], [42000, 30000, 12000]);
  assert.equal(c.warnings.length, 0, "la línea libre no avisa");
  // Un descuento que se come toda la parte del paciente baja la de la entidad.
  const d = saleCoverage(lines, ts, "2026-12-06", 15000);
  assert.deepEqual([d.total, d.agreement, d.patient], [27000, 27000, 0]);
});

// ---------- Integración ----------

const CENTRO = "seed_cm_clinic_centro";
const tag = `zzconv${Date.now().toString(36)}`;
type Sess = { userId: string; clinicId: string; role: string; permissions: string[] };
let admin: Sess;
let sec: Sess;
let registerId = "";
let shiftId = "";
let patientId = "";
let otherPatientId = "";
let agreementId = "";
let treatment: { id: string; price: number };
let dbOk = false;

before(async () => {
  dbOk = await prisma.agreement
    .count()
    .then(() => true)
    .catch(() => false);
  if (!dbOk) return;
  const mk = async (email: string, role: "ADMIN" | "SECRETARY", permissions: string[]) => {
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
  sec = await mk(`${tag}.sec@medigest.test`, "SECRETARY", ["AGENDA", "CAJA", "PATIENTS"]);
  registerId = (await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja ${tag}` } })).id;
  const t = await prisma.treatment.findFirstOrThrow({ where: { clinicId: CENTRO, price: { gt: 10000 } } });
  treatment = { id: t.id, price: Math.round(Number(t.price)) };
  const mkPatient = async (n: number) => {
    const r = Math.floor(Math.random() * 1e8);
    return (
      await prisma.patient.create({
        data: { clinicId: CENTRO, firstName: `Convenio${n}`, lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KC${tag}${n}` },
      })
    ).id;
  };
  patientId = await mkPatient(1);
  otherPatientId = await mkPatient(2);
});

after(async () => {
  if (dbOk && admin) {
    const users = [admin.userId, sec.userId];
    const sales = await prisma.sale.findMany({ where: { createdById: { in: users } }, select: { id: true } });
    await prisma.agreementReceivable.deleteMany({ where: { saleId: { in: sales.map((s) => s.id) } } });
    await prisma.sale.deleteMany({ where: { id: { in: sales.map((s) => s.id) } } });
    await prisma.patientAgreement.deleteMany({ where: { patientId: { in: [patientId, otherPatientId] } } });
    if (agreementId) await prisma.agreement.deleteMany({ where: { id: agreementId } });
    await prisma.cashShift.deleteMany({ where: { registerId } });
    await prisma.cashRegister.deleteMany({ where: { id: registerId } });
    await prisma.patient.deleteMany({ where: { id: { in: [patientId, otherPatientId] } } });
    await prisma.internalAlert.deleteMany({ where: { createdById: { in: users } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { author: { in: users } }] } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  await prisma.$disconnect();
});

test("integración: cobro con convenio, cuenta por cobrar, tarifa nueva y anulación", async (t) => {
  if (!dbOk) return t.skip("sin base de datos o sin la migración aplicada");
  const A = await import("../src/server/agreements/AgreementsService");
  const Cash = await import("../src/server/cash/CashService");
  const today = chileDateString(new Date());

  // Solo Administración crea convenios.
  await assert.rejects(() => A.createAgreement(sec, { name: `Isapre ${tag}`, kind: "ISAPRE" }), /Solo Administración/);
  const ag = await A.createAgreement(admin, { name: `Isapre ${tag}`, kind: "ISAPRE", paymentTermDays: 45 });
  agreementId = ag.id;
  await A.addTariff(admin, ag.id, {
    treatmentId: treatment.id,
    coverageKind: "PERCENT",
    coverageValue: 0,
    copay: 5000,
    validFrom: addDaysToDateString(today, -30),
  });
  await A.addTariff(admin, ag.id, { treatmentId: null, coverageKind: "PERCENT", coverageValue: 50, validFrom: addDaysToDateString(today, -30) });
  await assert.rejects(
    () => A.addTariff(admin, ag.id, { treatmentId: treatment.id, coverageKind: "PERCENT", coverageValue: 80, validFrom: today }),
    (e: unknown) => e instanceof A.AgreementError && e.status === 409 && /Se cruza/.test(e.message),
  );

  // El paciente sin el convenio no puede usarlo; con él, recepción lo asocia con su número de afiliado.
  await assert.rejects(
    () => Cash.createSale(sec, { patientId: otherPatientId, agreementId: ag.id, items: [{ treatmentId: treatment.id }] }),
    /no tiene ese convenio/,
  );
  await A.savePatientAgreement(sec, patientId, { agreementId: ag.id, memberNumber: "AF-123" });
  const options = await A.checkoutAgreements(CENTRO, patientId);
  assert.equal(options.length, 1);
  assert.equal(options[0].tariffs.length, 2);

  // Cobro: la prestación con copago y un insumo libre (sin cobertura).
  const sale = await Cash.createSale(sec, {
    patientId,
    agreementId: ag.id,
    items: [{ treatmentId: treatment.id }, { description: "Insumos", unitPrice: 3000 }],
  });
  const entity = treatment.price - 5000;
  assert.equal(sale.total, treatment.price + 3000);
  assert.equal(sale.agreementAmount, entity);
  assert.equal(sale.balance, 5000 + 3000, "el paciente paga copago + insumo");
  const rec = await prisma.agreementReceivable.findUniqueOrThrow({ where: { saleId: sale.id } });
  assert.deepEqual([rec.amount, rec.status, rec.memberNumber], [entity, "PENDING", "AF-123"]);

  // El paciente paga su parte: el cobro queda pagado y la entidad sigue debiendo.
  shiftId = (await Cash.openShift(sec, { registerId, openingAmount: 0 })).id;
  await assert.rejects(() => Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: sale.total }] }), /superan el saldo/);
  const paid = await Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: 8000 }] });
  assert.deepEqual([paid.sale.status, paid.sale.balance], ["PAID", 0]);

  // Cambiar la tarifa no toca lo vendido.
  const tariff = (await prisma.agreementTariff.findFirstOrThrow({ where: { agreementId: ag.id, treatmentId: treatment.id } })).id;
  await A.updateTariff(admin, ag.id, tariff, {
    treatmentId: treatment.id,
    coverageKind: "PERCENT",
    coverageValue: 0,
    copay: 9000,
    validFrom: addDaysToDateString(today, -30),
  });
  assert.equal((await prisma.agreementReceivable.findUniqueOrThrow({ where: { saleId: sale.id } })).amount, entity);
  assert.equal((await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.id, treatmentId: treatment.id } })).agreementAmount, entity);

  // Reporte por entidad, factura y pago.
  const report = await A.listReceivables(admin, { agreementId: ag.id });
  assert.equal(report.items.length, 1);
  assert.equal(report.byAgreement[0].pending, entity);
  await assert.rejects(() => A.updateReceivable(sec, rec.id, { action: "invoice", invoiceRef: "F-1" }), /Solo Administración/);
  const inv = await A.updateReceivable(admin, rec.id, { action: "invoice", invoiceRef: "F-1", invoicedAt: today });
  assert.equal(inv.dueDate, addDaysToDateString(today, 45), "vence según el plazo del convenio");

  // Facturada: no se puede anular el cobro hasta volverla a «por facturar».
  const second = await Cash.createSale(sec, { patientId, agreementId: ag.id, items: [{ treatmentId: treatment.id }] });
  assert.equal(second.agreementAmount, treatment.price - 9000, "la venta nueva usa la tarifa nueva");
  const rec2 = await prisma.agreementReceivable.findUniqueOrThrow({ where: { saleId: second.id } });
  await A.updateReceivable(admin, rec2.id, { action: "invoice", invoiceRef: "F-2" });
  await assert.rejects(() => Cash.voidSale(admin, { saleId: second.id, reason: "Prueba" }), /ya está facturada o pagada/);
  await A.updateReceivable(admin, rec2.id, { action: "reopen" });
  await Cash.voidSale(admin, { saleId: second.id, reason: "Prueba" });
  assert.equal((await prisma.agreementReceivable.findUniqueOrThrow({ where: { saleId: second.id } })).status, "VOIDED");
  await assert.rejects(() => A.updateReceivable(admin, rec2.id, { action: "pay" }), /anuló/);

  const done = await A.updateReceivable(admin, rec.id, { action: "pay", paidAmount: entity - 1000, paymentRef: "TRX-9" });
  assert.deepEqual([done.status, done.paidAmount], ["PAID", entity - 1000]);
  const final = await A.listReceivables(admin, { agreementId: ag.id });
  assert.deepEqual([final.byAgreement[0].paid, final.byAgreement[0].pending], [entity - 1000, 0], "la anulada no suma");
});

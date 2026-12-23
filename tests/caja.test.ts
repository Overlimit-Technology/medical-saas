// Caja completa y POS contra la base local (sin servidor). Crea su propia caja y limpia lo que crea.
// Usa la sede y el paciente de los datos de prueba (npm run seed:test).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import * as Cash from "../src/server/cash/CashService";
import * as Pos from "../src/server/pos/PosService";

process.env.POS_SIM_DELAY_MS ??= "150";
const CENTRO = "seed_cm_clinic_centro";
const NORTE = "seed_cm_clinic_norte";
const PACIENTE = "seed_cm_pat_ctro_18";
const tag = `zz${Date.now().toString(36)}`;
let sec: Cash.CashSession;
let admin: Cash.CashSession;
let registerId = "";
let shiftId = "";
let treatment: { id: string; price: number };
let terminalId = "";
const adminEmail = `${tag}.admin@medigest.test`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  const mk = async (email: string, role: "ADMIN" | "SECRETARY", permissions: string[], password: string) => {
    const u = await prisma.user.create({ data: { email, role, permissions, status: "ACTIVE", passwordHash: await hashPassword(password), clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } } } });
    return { userId: u.id, clinicId: CENTRO, role, permissions } as Cash.CashSession;
  };
  admin = await mk(adminEmail, "ADMIN", [], "Clave-admin-1");
  sec = await mk(`${tag}.sec@medigest.test`, "SECRETARY", ["AGENDA", "CAJA"], "x-Clave-2");
  registerId = (await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja ${tag}` } })).id;
  const t = await prisma.treatment.findFirstOrThrow({ where: { clinicId: CENTRO } });
  treatment = { id: t.id, price: Math.round(Number(t.price)) };
  terminalId = (await prisma.posTerminal.create({ data: { clinicId: CENTRO, registerId, providerTerminalId: `T-${tag}`, name: "POS prueba" } })).id;
});

after(async () => {
  const sales = await prisma.sale.findMany({ where: { createdById: { in: [sec.userId, admin.userId] } }, select: { id: true } });
  const ids = sales.map((s) => s.id);
  await prisma.posEvent.deleteMany({ where: { transaction: { saleId: { in: ids } } } });
  await prisma.posTransaction.deleteMany({ where: { saleId: { in: ids } } });
  await prisma.refund.deleteMany({ where: { saleId: { in: ids } } });
  await prisma.sale.deleteMany({ where: { id: { in: ids } } });
  // GC02: cada egreso del turno deja su gasto pagado (sin FK al movimiento).
  await prisma.expense.deleteMany({ where: { createdById: { in: [sec.userId, admin.userId] } } });
  await prisma.cashEntry.deleteMany({ where: { shift: { registerId } } });
  await prisma.posTerminal.deleteMany({ where: { id: terminalId } });
  await prisma.cashShift.deleteMany({ where: { registerId } });
  await prisma.cashRegister.deleteMany({ where: { id: registerId } });
  await prisma.internalAlert.deleteMany({ where: { createdById: { in: [sec.userId, admin.userId] } } });
  await prisma.auditLog.deleteMany({ where: { author: { in: [sec.userId, admin.userId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [sec.userId, admin.userId] } } });
  await prisma.$disconnect();
});

test("sin caja abierta no se registran pagos ni egresos", async () => {
  const sale = await Cash.createSale(sec, { items: [{ description: "Certificado", unitPrice: 5000 }] });
  await assert.rejects(() => Cash.addPayments(sec, { saleId: sale.id, shiftId: "no-existe", payments: [{ method: "CASH", amount: 5000 }] }), /caja abierta/);
  await assert.rejects(() => Cash.addEntry(sec, { type: "EXPENSE", amount: 1000, description: "Aseo", shiftId: "no-existe" }), /caja abierta/);
});

test("abrir caja con monto inicial; no se abre dos veces", async () => {
  shiftId = (await Cash.openShift(sec, { registerId, openingAmount: 20000 })).id;
  await assert.rejects(() => Cash.openShift(admin, { registerId, openingAmount: 0 }), /ya está abierta/);
  assert.equal((await Cash.expectedByMethod(shiftId, 20000)).CASH, 20000);
});

test("cobro con varios ítems, pago mixto, vuelto y abono que deja deuda", async () => {
  const sale = await Cash.createSale(sec, { patientId: PACIENTE, items: [{ treatmentId: treatment.id, quantity: 2 }, { description: "Insumos", unitPrice: 3000 }] });
  const total = treatment.price * 2 + 3000;
  assert.equal(sale.total, total);
  const first = await Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: 10000, received: 20000 }, { method: "TRANSFER", amount: 2000, reference: "OP-123" }] });
  assert.equal(first.change, 10000, "vuelto");
  assert.equal(first.sale.status, "PARTIAL");
  assert.equal(first.sale.balance, total - 12000);
  assert.ok((await Cash.listDebts(sec)).some((d) => d.saleId === sale.id && d.balance === total - 12000), "aparece como deuda");
  await assert.rejects(() => Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: total }] }), /superan el saldo/);
  await assert.rejects(() => Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "TRANSFER", amount: 100 }] }), /número de operación/);
  const rest = await Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "DEBIT", amount: total - 12000 }] });
  assert.equal(rest.sale.status, "PAID");
  assert.equal(rest.sale.balance, 0);
});

test("descuento: motivo obligatorio y, sobre el tope, autorización de un Administrador", async () => {
  await assert.rejects(() => Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 10000 }], discount: { kind: "PERCENT", value: 5, reason: " " } }), /motivo/);
  const ok = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 10000 }], discount: { kind: "PERCENT", value: 10, reason: "Paciente frecuente" } });
  assert.equal(ok.total, 9000);
  const over = { items: [{ description: "Consulta", unitPrice: 10000 }], discount: { kind: "PERCENT" as const, value: 30, reason: "Convenio" } };
  await assert.rejects(() => Cash.createSale(sec, over), (e: Cash.CashError) => e.code === "AUTH_REQUIRED");
  await assert.rejects(() => Cash.createSale(sec, { ...over, authorization: { email: adminEmail, password: "mala" } }), (e: Cash.CashError) => e.code === "AUTH_REQUIRED");
  const authorized = await Cash.createSale(sec, { ...over, authorization: { email: adminEmail, password: "Clave-admin-1" } });
  assert.equal(authorized.total, 7000);
  assert.equal(authorized.authorizedById, admin.userId);
});

test("anular exige motivo y autorización; nada se borra", async () => {
  const sale = await Cash.createSale(sec, { items: [{ description: "Certificado", unitPrice: 4000 }] });
  await Cash.addPayments(sec, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: 4000 }] });
  const before = (await Cash.expectedByMethod(shiftId, 20000)).CASH;
  await assert.rejects(() => Cash.voidSale(sec, { saleId: sale.id, reason: "Error" }), (e: Cash.CashError) => e.code === "AUTH_REQUIRED");
  await Cash.voidSale(sec, { saleId: sale.id, reason: "Cobro duplicado", authorization: { email: adminEmail, password: "Clave-admin-1" } });
  const row = await prisma.sale.findUniqueOrThrow({ where: { id: sale.id }, include: { payments: true } });
  assert.equal(row.status, "VOIDED");
  assert.equal(row.payments[0].status, "VOIDED");
  assert.equal((await Cash.expectedByMethod(shiftId, 20000)).CASH, before - 4000, "el efectivo esperado baja");
});

test("devolución parcial como egreso ligado al cobro; no más de lo pagado", async () => {
  const sale = await Cash.createSale(admin, { items: [{ description: "Procedimiento", unitPrice: 30000 }] });
  await Cash.addPayments(admin, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: 30000 }] });
  await assert.rejects(() => Cash.refundSale(admin, { saleId: sale.id, amount: 40000, method: "CASH", reason: "x", shiftId }), /más de lo que se pagó/);
  await Cash.refundSale(admin, { saleId: sale.id, amount: 10000, method: "CASH", reason: "Sesión no realizada", shiftId });
  assert.equal((await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } })).status, "PAID");
  await Cash.refundSale(admin, { saleId: sale.id, amount: 20000, method: "CASH", reason: "Resto", shiftId });
  assert.equal((await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } })).status, "REFUNDED");
});

test("egreso no puede superar el efectivo de la caja", async () => {
  await assert.rejects(() => Cash.addEntry(sec, { type: "WITHDRAWAL", amount: 99_999_999, description: "Depósito", shiftId }), /no alcanza/);
  await Cash.addEntry(sec, { type: "EXPENSE", amount: 2000, description: "Colación", shiftId });
});

test("otra sede no ve ni toca los cobros", async () => {
  const sale = await Cash.createSale(sec, { items: [{ description: "Certificado", unitPrice: 1000 }] });
  const norte = { ...admin, clinicId: NORTE };
  await assert.rejects(() => Cash.getSale(norte, sale.id), /no encontrado/);
  await assert.rejects(() => Cash.addPayments(norte, { saleId: sale.id, shiftId, payments: [{ method: "CASH", amount: 1000 }] }));
  await assert.rejects(() => Cash.createSale(sec, { patientId: "paciente-de-otra-sede", items: [{ description: "x", unitPrice: 1 }] }), /Paciente no encontrado/);
});

test("POS aprobado: se registra una sola vez aunque el clic y el webhook se repitan", async () => {
  const sale = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 25000 }] });
  const key = `${tag}-ok-1`;
  const [a, b] = await Promise.all([Pos.startCharge(sec, { saleId: sale.id, terminalId, amount: 25004, idempotencyKey: key }).catch((e) => e), Pos.startCharge(sec, { saleId: sale.id, terminalId, amount: 25004, idempotencyKey: key }).catch((e) => e)]);
  assert.ok(a instanceof Error && b instanceof Error, "monto mayor al saldo se rechaza");
  const sale2 = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 25004 }] }); // termina en 4: webhook duplicado
  const [x, y] = await Promise.all([Pos.startCharge(sec, { saleId: sale2.id, terminalId, amount: 25004, idempotencyKey: key }), Pos.startCharge(sec, { saleId: sale2.id, terminalId, amount: 25004, idempotencyKey: key })]);
  assert.equal(x.id, y.id, "doble clic = un solo intento");
  await wait(900);
  const done = await Pos.chargeStatus(sec, x.id);
  assert.equal(done.status, "APPROVED");
  assert.ok(done.authCode && done.last4);
  const payments = await prisma.salePayment.findMany({ where: { saleId: sale2.id } });
  assert.equal(payments.length, 1, "un solo pago en caja");
  assert.equal(payments[0].posTransactionId, x.id);
  assert.equal((await prisma.sale.findUniqueOrThrow({ where: { id: sale2.id } })).status, "PAID");
});

test("POS rechazado y cancelado no registran pago", async () => {
  for (const [amount, status] of [[10001, "REJECTED"], [10003, "CANCELLED"]] as const) {
    const sale = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: amount }] });
    const t = await Pos.startCharge(sec, { saleId: sale.id, terminalId, amount, idempotencyKey: `${tag}-${status}` });
    await wait(700);
    assert.equal((await Pos.chargeStatus(sec, t.id)).status, status);
    assert.equal(await prisma.salePayment.count({ where: { saleId: sale.id } }), 0);
  }
});

test("POS: timeout y luego el webhook tardío concilia sin duplicar", async () => {
  const sale = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 15002 }] }); // termina en 2: nunca responde
  const t = await Pos.startCharge(sec, { saleId: sale.id, terminalId, amount: 15002, idempotencyKey: `${tag}-late` });
  await prisma.posTransaction.update({ where: { id: t.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await Pos.chargeStatus(sec, t.id)).status, "TIMEOUT");
  assert.equal(await prisma.salePayment.count({ where: { saleId: sale.id } }), 0);
  const providerId = (await prisma.posTransaction.findUniqueOrThrow({ where: { id: t.id } })).providerId!;
  const late = { providerId, eventId: `evt-${tag}-late`, status: "APPROVED" as const, authCode: "123456", last4: "4242", cardType: "CREDIT" as const };
  assert.equal((await Pos.handleProviderResult(late, "WEBHOOK")).duplicate, false);
  assert.equal((await Pos.handleProviderResult(late, "WEBHOOK")).duplicate, true, "webhook repetido se ignora");
  assert.equal(await prisma.salePayment.count({ where: { saleId: sale.id } }), 1);
  assert.equal((await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } })).status, "PAID");
});

test("POS: terminal desconectado da error claro; la firma del webhook se valida", async () => {
  const off = await prisma.posTerminal.create({ data: { clinicId: CENTRO, providerTerminalId: `OFF-${tag}`, name: "Apagado" } });
  const sale = await Cash.createSale(sec, { items: [{ description: "Consulta", unitPrice: 9000 }] });
  const t = await Pos.startCharge(sec, { saleId: sale.id, terminalId: off.id, amount: 9000, idempotencyKey: `${tag}-off-1` });
  assert.equal(t.status, "ERROR");
  assert.equal((await Pos.testTerminal(sec, off.id)).status, "OFFLINE");
  await prisma.posEvent.deleteMany({ where: { transactionId: t.id } });
  await prisma.posTransaction.delete({ where: { id: t.id } });
  await prisma.posTerminal.delete({ where: { id: off.id } });
  process.env.POS_WEBHOOK_SECRET = "secreto-de-prueba";
  const { createHmac } = await import("node:crypto");
  const body = JSON.stringify({ a: 1 });
  assert.equal(Pos.validWebhookSignature(body, createHmac("sha256", "secreto-de-prueba").update(body).digest("hex")), true);
  assert.equal(Pos.validWebhookSignature(body, "firma-falsa"), false);
  assert.equal(Pos.validWebhookSignature(body, null), false);
});

test("cierre: un medio puede quedar en negativo por devoluciones, el efectivo no", async () => {
  const reg = await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja neg ${tag}` } });
  const shift = await prisma.cashShift.create({ data: { clinicId: CENTRO, registerId: reg.id, openedById: sec.userId, holderId: sec.userId, openingAmount: 1000 } });
  try {
    await prisma.cashEntry.create({ data: { clinicId: CENTRO, shiftId: shift.id, type: "EXPENSE", method: "TRANSFER", amount: 10000, description: "Devolución por transferencia", createdById: sec.userId } });
    const expected = await Cash.expectedByMethod(shift.id, 1000);
    assert.equal(expected.TRANSFER, -10000);
    await assert.rejects(() => Cash.closeShift(sec, { shiftId: shift.id, counted: { ...expected, CASH: -1 } }), /Efectivo/);
    await assert.rejects(() => Cash.closeShift(sec, { shiftId: shift.id, counted: { ...expected, TRANSFER: -10001 } }), /Transferencia/);
    const closed = await Cash.closeShift(sec, { shiftId: shift.id, counted: expected });
    assert.equal(closed.difference, 0);
  } finally {
    await prisma.cashEntry.deleteMany({ where: { shiftId: shift.id } });
    await prisma.cashShift.deleteMany({ where: { id: shift.id } });
    await prisma.cashRegister.delete({ where: { id: reg.id } });
  }
});

test("cierre con arqueo: diferencia exige comentario; después no se registran movimientos", async () => {
  const expected = await Cash.expectedByMethod(shiftId, 20000);
  const counted = Object.fromEntries(Object.entries(expected).map(([m, v]) => [m, v]));
  counted.CASH = expected.CASH - 500;
  await assert.rejects(() => Cash.closeShift(sec, { shiftId, counted }), /comentario/);
  const closed = await Cash.closeShift(sec, { shiftId, counted, comment: "Faltó vuelto de un paciente" });
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.difference, -500);
  await assert.rejects(() => Cash.addEntry(sec, { type: "EXPENSE", amount: 100, description: "x", shiftId }), /caja abierta/);
  const report = await Cash.cashReport(admin, new Date(Date.now() - 3600_000), new Date(Date.now() + 3600_000));
  assert.ok(report.totals.collected > 0 && report.byMethod.length > 0);
});

// GC02: pagos y gastos. Unitarias de vencimientos y totales por mes y categoría y, contra la base de desarrollo en
// MediGest Centro: permisos, aviso de vencimiento una sola vez, pago desde la caja ligado al egreso, egreso de la caja
// que crea su gasto pagado, anulación y totales. Crea sus propios usuarios, caja, proveedor y gastos, y los borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import { addDaysToDateString, chileDateString } from "../src/lib/chileTime";
import { daysBetween, dueState, monthLabel, needsDueAlert, summarize, NO_CATEGORY } from "../src/lib/expenses/summary";

test("vencimientos: estado y cuándo avisar", () => {
  const today = "2026-12-06";
  assert.equal(daysBetween("2026-12-06", "2027-01-05"), 30);
  assert.equal(dueState({ status: "PENDING", dueDate: "2026-12-01" }, today), "overdue");
  assert.equal(dueState({ status: "PENDING", dueDate: today }, today), "today");
  assert.equal(dueState({ status: "PENDING", dueDate: "2026-12-13" }, today), "soon");
  assert.equal(dueState({ status: "PENDING", dueDate: "2026-12-14" }, today), "later");
  assert.equal(dueState({ status: "PAID", dueDate: "2026-12-01" }, today), null, "pagado no vence");
  assert.equal(dueState({ status: "PENDING", dueDate: null }, today), null, "sin vencimiento");
  assert.ok(needsDueAlert({ status: "PENDING", dueDate: "2026-12-09", dueAlertAt: null }, today), "a 3 días");
  assert.ok(needsDueAlert({ status: "PENDING", dueDate: "2026-11-20", dueAlertAt: null }, today), "vencido sin aviso");
  assert.equal(needsDueAlert({ status: "PENDING", dueDate: "2026-12-10", dueAlertAt: null }, today), false, "a 4 días todavía no");
  assert.equal(needsDueAlert({ status: "PENDING", dueDate: "2026-12-07", dueAlertAt: new Date() }, today), false, "ya avisado");
  assert.equal(needsDueAlert({ status: "VOIDED", dueDate: "2026-12-07", dueAlertAt: null }, today), false);
});

test("totales por mes y categoría, sin los anulados", () => {
  const s = summarize([
    { date: "2026-11-03", amount: 10000, status: "PAID", category: "Insumos" },
    { date: "2026-11-20", amount: 5000, status: "PENDING", category: "Arriendo" },
    { date: "2026-12-01", amount: 7000, status: "PAID", category: "Insumos" },
    { date: "2026-12-02", amount: 2000, status: "PAID", category: null },
    { date: "2026-12-03", amount: 99999, status: "VOIDED", category: "Insumos" },
  ]);
  assert.deepEqual(
    s.months.map((m) => [m.month, m.paid, m.pending, m.total, m.count]),
    [
      ["2026-11", 10000, 5000, 15000, 2],
      ["2026-12", 9000, 0, 9000, 2],
    ],
  );
  assert.deepEqual(s.categories[0], { name: "Insumos", total: 17000 });
  assert.equal(s.cells["2026-12"][NO_CATEGORY], 2000);
  assert.deepEqual(s.totals, { paid: 19000, pending: 5000, total: 24000, count: 4 });
  assert.equal(monthLabel("2026-12"), "diciembre 2026");
  assert.deepEqual(summarize([]).months, []);
});

// ---------- Integración ----------

const CENTRO = "seed_cm_clinic_centro";
const tag = `zzgas${Date.now().toString(36)}`;
type Sess = { userId: string; clinicId: string; role: string; permissions: string[] };
let admin: Sess;
let viewer: Sess;
let sec: Sess;
let registerId = "";
let dbOk = false;

before(async () => {
  dbOk = await prisma.expense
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
  viewer = await mk(`${tag}.rep@medigest.test`, "SECRETARY", ["REPORTES"]);
  sec = await mk(`${tag}.sec@medigest.test`, "SECRETARY", ["AGENDA", "CAJA"]);
  registerId = (await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja ${tag}` } })).id;
});

after(async () => {
  if (dbOk && admin) {
    const users = [admin.userId, viewer.userId, sec.userId];
    const expenses = await prisma.expense.findMany({ where: { createdById: { in: users } }, select: { id: true } });
    const ids = expenses.map((e) => e.id);
    await prisma.internalAlert.deleteMany({ where: { OR: [{ referenceType: "EXPENSE", referenceId: { in: ids } }, { createdById: { in: users } }] } });
    await prisma.expense.deleteMany({ where: { id: { in: ids } } });
    await prisma.supplier.deleteMany({ where: { clinicId: CENTRO, name: { startsWith: tag } } });
    await prisma.costCenter.deleteMany({ where: { clinicId: CENTRO, name: { startsWith: tag } } });
    const shifts = await prisma.cashShift.findMany({ where: { registerId }, select: { id: true } });
    await prisma.cashEntry.deleteMany({ where: { shiftId: { in: shifts.map((s) => s.id) } } });
    await prisma.cashShift.deleteMany({ where: { registerId } });
    await prisma.cashRegister.deleteMany({ where: { id: registerId } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { author: { in: users } }] } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  await prisma.$disconnect();
});

test("integración: gasto por pagar, aviso, pago desde la caja, egreso del turno y anulación", async (t) => {
  if (!dbOk) return t.skip("sin base de datos o sin la migración aplicada");
  const E = await import("../src/server/expenses/ExpensesService");
  const Cash = await import("../src/server/cash/CashService");
  const today = chileDateString(new Date());

  // Permisos: solo Administración registra; Reportes consulta; la caja sola no ve gastos.
  await assert.rejects(() => E.createExpense(viewer, { description: "x", amount: 1000, date: today }), /Solo Administración/);
  await assert.rejects(() => E.listExpenses(sec, {}), /Acceso denegado/);

  const supplier = await E.saveSupplier(admin, { name: `${tag} Insumos SpA`, taxId: "76.123.456-0" });
  const center = await E.saveCostCenter(admin, { name: `${tag} Box 1` });
  const cats = await E.listCategories(admin);
  assert.ok(cats.length > 0, "categorías por defecto");
  await assert.rejects(() => E.createExpense(admin, { description: "x", amount: 1000, date: today, dueDate: addDaysToDateString(today, -1) }), /antes/);

  // Vence en 2 días: el aviso sale una sola vez.
  const due = await E.createExpense(admin, {
    supplierId: supplier.id,
    categoryId: cats[0].id,
    costCenterId: center.id,
    description: `${tag} guantes`,
    amount: 45000,
    date: today,
    dueDate: addDaysToDateString(today, 2),
    documentRef: "F-100",
  });
  const alerts = () => prisma.internalAlert.count({ where: { referenceType: "EXPENSE", referenceId: due.id } });
  assert.equal(await alerts(), 1, "createExpense barre y avisa");
  await E.sweepDueAlerts(new Date(), CENTRO);
  assert.equal(await alerts(), 1, "no repite el aviso");
  const later = await E.createExpense(admin, { description: `${tag} arriendo`, amount: 300000, date: today, dueDate: addDaysToDateString(today, 20) });
  assert.equal(await prisma.internalAlert.count({ where: { referenceType: "EXPENSE", referenceId: later.id } }), 0, "lejos del vencimiento");

  // Cuentas por pagar: el proveedor debe lo pendiente.
  const payables = await E.listPayables(viewer);
  assert.ok(payables.items.some((i: { id: string }) => i.id === due.id));
  const sups = await E.listSuppliers(admin);
  assert.equal(sups.find((x: { id: string }) => x.id === supplier.id)?.owed, 45000);

  // Pagar desde la caja: sale del turno como egreso ligado.
  await assert.rejects(() => E.payExpense(admin, due.id, { method: "CASH", fromShift: true }), /turno|caja/i, "sin turno abierto");
  await Cash.openShift(admin, { registerId, openingAmount: 100000 });
  const paid = await E.payExpense(admin, due.id, { method: "CASH", fromShift: true });
  assert.equal(paid.status, "PAID");
  assert.ok(paid.cashEntryId, "ligado al egreso");
  const entry = await prisma.cashEntry.findUniqueOrThrow({ where: { id: paid.cashEntryId! } });
  assert.deepEqual([entry.type, entry.amount], ["EXPENSE", 45000]);
  assert.match(entry.description, /Insumos SpA: .*guantes/);
  await assert.rejects(() => E.payExpense(admin, due.id, { method: "CASH" }), /ya está pagado/);
  await assert.rejects(() => E.voidExpense(admin, due.id), /desde la caja/);
  await assert.rejects(() => E.updateExpense(admin, due.id, { description: `${tag} guantes`, amount: 50000, date: today }), /monto no se puede cambiar/);

  // Un egreso hecho en la caja crea su gasto pagado.
  const direct = await Cash.addEntry(admin, { type: "EXPENSE", amount: 8000, method: "CASH", description: `${tag} taxi` });
  const mirror = await prisma.expense.findUniqueOrThrow({ where: { cashEntryId: direct.id } });
  assert.deepEqual([mirror.status, mirror.amount, mirror.method, mirror.paidDate], ["PAID", 8000, "CASH", today]);
  // Un retiro no es gasto.
  const w = await Cash.addEntry(admin, { type: "WITHDRAWAL", amount: 1000, method: "CASH", description: `${tag} retiro` });
  assert.equal(await prisma.expense.count({ where: { cashEntryId: w.id } }), 0);

  // Pagar fuera de la caja y anular otro.
  const p2 = await E.payExpense(admin, later.id, { method: "TRANSFER", date: today });
  assert.deepEqual([p2.status, p2.method, p2.cashEntryId], ["PAID", "TRANSFER", null]);
  const v = await E.createExpense(admin, { description: `${tag} error`, amount: 999, date: today });
  await E.voidExpense(admin, v.id);
  await assert.rejects(() => E.payExpense(admin, v.id, { method: "CASH" }), /anulado/);

  // Totales del período: los anulados no suman.
  const list = await E.listExpenses(viewer, { from: today, to: today });
  const mine = list.items.filter((i: { description: string }) => i.description.startsWith(tag));
  assert.equal(mine.length, 4);
  const ours = summarize(mine.map((i: { date: string; amount: number; status: string }) => ({ ...i, category: null })));
  assert.equal(ours.totals.total, 45000 + 8000 + 300000);
  assert.ok(list.summary.totals.total >= ours.totals.total);
});

// Rediseño fase 5 · El mes de los insumos: contar, avisar, pedir y recibir. Con base LOCAL; crea sus datos y los borra.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import type { SessionContext } from "../src/server/auth/requireSession";
import { orderMessage, suggestedOrder, supplyState } from "../src/lib/inventory/monthly";
import { InventoryService } from "../src/server/inventory/InventoryService";
import { MonthlyService } from "../src/server/inventory/MonthlyService";
import { reportLow, syncNotices } from "../src/server/inventory/notices";

const TAG = `insumos-${Date.now()}`;
const DAY = 86_400_000;
const NOW = new Date();
let clinicId = "";
let admin: SessionContext;
let recep: SessionContext;
let encargada: SessionContext;
let warehouseId = "";
let guantes = "";
let alcohol = "";

const person = async (n: string, role: "ADMIN" | "SECRETARY", permissions: string[]) => {
  const u = await prisma.user.create({ data: { email: `${TAG}-${n}@test.local`, name: n, passwordHash: "x", role, permissions, status: "ACTIVE", clinicMemberships: { create: { clinicId } } } as never });
  return { userId: u.id, clinicId, role, permissions, isSuperAdmin: false } as unknown as SessionContext;
};
const product = (name: string, over: object = {}) => prisma.inventoryProduct.create({ data: { clinicId, name, unit: "caja", minStock: 2, createdAt: new Date(NOW.getTime() - 60 * DAY), ...over } });

before(async () => {
  const c = await prisma.clinic.create({ data: { name: TAG, city: "Santiago" } as never });
  clinicId = c.id;
  admin = await person("Admin", "ADMIN", []);
  recep = await person("Recepcion", "SECRETARY", ["AGENDA"]);
  encargada = await person("Encargada", "SECRETARY", ["INVENTARIO"]);
  warehouseId = (await prisma.inventoryWarehouse.create({ data: { clinicId, name: "Bodega" } })).id;
  guantes = (await product("Guantes")).id;
  alcohol = (await product("Alcohol")).id;
});
after(async () => {
  await prisma.task.deleteMany({ where: { clinicId } });
  await prisma.internalAlert.deleteMany({ where: { clinicId } });
  await prisma.expense.deleteMany({ where: { clinicId } });
  await prisma.inventoryOrder.deleteMany({ where: { clinicId } });
  await prisma.inventoryCount.deleteMany({ where: { clinicId } });
  await prisma.inventoryProduct.deleteMany({ where: { clinicId } });
  await prisma.auditLog.deleteMany({ where: { clinicId } }).catch(() => undefined);
  await prisma.clinic.delete({ where: { id: clinicId } });
  await prisma.user.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.$disconnect();
});

test("días que alcanza y pedido: un mes más una semana, menos lo que hay y lo que viene", () => {
  const old = new Date(NOW.getTime() - 90 * DAY);
  const p = { total: 6, minStock: 2, used: 90, createdAt: old };
  assert.equal(supplyState(p, NOW).text, "Queda para unos 6 días");
  assert.equal(supplyState(p, NOW).level, "low");
  assert.equal(suggestedOrder({ ...p, coming: 0, reported: false }, NOW), 31);
  assert.equal(suggestedOrder({ ...p, coming: 31, reported: false }, NOW), 0, "ya viene en camino");
  const fresh = { total: 1, minStock: 3, used: 0, createdAt: NOW };
  assert.equal(suggestedOrder({ ...fresh, coming: 0, reported: false }, NOW), 5, "primer mes: hasta el doble del mínimo");
  assert.equal(suggestedOrder({ ...fresh, total: 20, coming: 0, reported: true }, NOW), 1, "si alguien avisó, se pide al menos uno");
  assert.match(orderMessage("Clínica", [{ name: "Guantes", unit: "caja", quantity: 2 }]), /• Guantes: 2 cajas/);
});

test("contar deja el stock en lo que hay, guarda el consumo y no lo duplica si se corrige", async () => {
  await InventoryService.move(admin, { kind: "IN", productId: guantes, warehouseId, quantity: 10, unitCost: 5000 });
  assert.equal((await MonthlyService.saveCount(encargada, { productId: guantes, warehouseId, counted: 4 })).used, 6);
  assert.equal((await MonthlyService.saveCount(encargada, { productId: guantes, warehouseId, counted: 3 })).used, 7);
  const stock = await prisma.inventoryStock.aggregate({ where: { productId: guantes }, _sum: { quantity: true } });
  assert.equal(stock._sum.quantity, 3);
  await assert.rejects(MonthlyService.finishCount(encargada), /Falta contar 1 insumo/);
  await MonthlyService.saveCount(encargada, { productId: alcohol, warehouseId, counted: 20 });
  await MonthlyService.finishCount(encargada);
  assert.equal((await MonthlyService.count(encargada)).done, true);
  await assert.rejects(MonthlyService.count(recep), /Inventario/, "contar pide el permiso");
});

test("«Se está acabando» lo aprieta cualquiera y abre un solo aviso", async () => {
  const [a, b] = await Promise.all([reportLow(recep, alcohol), reportLow(admin, alcohol)]);
  assert.equal([a, b].filter((x) => x.already).length, 1);
  assert.equal(await prisma.inventoryNotice.count({ where: { productId: alcohol, resolvedAt: null } }), 1);
  const open = (await syncNotices(clinicId)).open.map((o) => o.name);
  assert.ok(open.includes("Alcohol"), "sigue abierto aunque la cuenta diga que alcanza");
});

test("a los 3 días sin pedido avisa también a Administración, una sola vez", async () => {
  await MonthlyService.saveSettings(admin, { ownerId: encargada.userId, day: 1 });
  await assert.rejects(MonthlyService.saveSettings(encargada, { ownerId: null, day: 1 }), /Administración/);
  await assert.rejects(MonthlyService.saveSettings(admin, { ownerId: recep.userId, day: 1 }), /permiso Inventario/);
  const toAdmin = () => prisma.internalAlertRecipient.count({ where: { userId: admin.userId, alert: { clinicId, title: { startsWith: "Sigue faltando Alcohol" } } } });
  await syncNotices(clinicId, new Date(NOW.getTime() + 2 * DAY));
  assert.equal(await toAdmin(), 0);
  await syncNotices(clinicId, new Date(NOW.getTime() + 3 * DAY));
  await syncNotices(clinicId, new Date(NOW.getTime() + 4 * DAY));
  assert.equal(await toAdmin(), 1);
});

test("recibir suma una sola vez, deja el gasto por pagar y cierra el aviso y su tarea", async () => {
  const task = () => prisma.task.count({ where: { clinicId, ruleKey: "STOCK_BAJO", status: "OPEN", title: { contains: "Alcohol" }, assignedToUserId: encargada.userId } });
  assert.equal(await task(), 1);
  const order = await MonthlyService.createOrder(encargada, { supplierId: null, channel: "PDF", lines: [{ productId: alcohol, quantity: 10 }] });
  const line = await prisma.inventoryOrderLine.findFirstOrThrow({ where: { orderId: order.id } });
  const input = { warehouseId, expense: true, lines: [{ id: line.id, received: 8, unitCost: 1500 }] };
  const r = await Promise.allSettled([MonthlyService.receiveOrder(encargada, order.id, input), MonthlyService.receiveOrder(encargada, order.id, input)]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await prisma.inventoryStock.aggregate({ where: { productId: alcohol }, _sum: { quantity: true } }))._sum.quantity, 28);
  const expenses = await prisma.expense.findMany({ where: { clinicId } });
  assert.deepEqual(expenses.map((e) => [e.amount, e.status]), [[12000, "PENDING"]]);
  assert.equal(await prisma.inventoryNotice.count({ where: { productId: alcohol, resolvedAt: null } }), 0);
  assert.equal(await task(), 0);
});

test("no se puede pedir ni contar insumos de otra sede", async () => {
  const other = { ...admin, clinicId: "otra-sede" } as SessionContext;
  await assert.rejects(MonthlyService.createOrder(other, { supplierId: null, channel: "PDF", lines: [{ productId: guantes, quantity: 1 }] }));
  await assert.rejects(reportLow(other, guantes));
});

import { prisma } from "@/lib/prisma";
import { USAGE_DAYS, usedUnits } from "@/lib/dashboard/operationMetrics";
import { expiryState } from "@/lib/inventory/inventory";
import { suggestedOrder, supplyState, type Tracking } from "@/lib/inventory/monthly";

/** Estado de cada insumo activo de la sede: lo que queda, para cuántos días, último costo, en camino y cuánto pedir. */
export async function supplyStates(clinicId: string, now = new Date()) {
  const [products, moves, costs, coming, notices] = await Promise.all([
    prisma.inventoryProduct.findMany({
      where: { clinicId, archived: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true, unit: true, minStock: true, tracking: true, createdAt: true, supplier: { select: { id: true, name: true, phone: true, email: true } }, stocks: { select: { quantity: true, expiresAt: true } } },
    }),
    prisma.inventoryMovement.findMany({ where: { clinicId, kind: { in: ["OUT", "ADJUST"] }, createdAt: { gte: new Date(now.getTime() - USAGE_DAYS * 86_400_000), lte: now } }, select: { productId: true, kind: true, quantity: true } }),
    prisma.inventoryMovement.findMany({ where: { clinicId, kind: "IN", unitCost: { gt: 0 } }, orderBy: [{ productId: "asc" }, { createdAt: "desc" }], distinct: ["productId"], select: { productId: true, unitCost: true } }),
    prisma.inventoryOrderLine.findMany({ where: { order: { clinicId, status: "SENT" } }, select: { productId: true, quantity: true } }),
    prisma.inventoryNotice.findMany({ where: { clinicId, resolvedAt: null }, select: { id: true, productId: true, source: true, createdAt: true, escalatedAt: true } }),
  ]);
  const used = usedUnits(moves);
  const cost = new Map(costs.map((c) => [c.productId, c.unitCost!]));
  const notice = new Map(notices.map((n) => [n.productId, n]));
  return products.map((p) => {
    // Lo vencido no se puede usar: no cuenta como stock.
    const total = p.stocks.reduce((a, s) => a + (expiryState(s.expiresAt, now) === "expired" ? 0 : s.quantity), 0);
    const base = { total, minStock: p.minStock, used: used.get(p.id) ?? 0, createdAt: p.createdAt };
    const onTheWay = coming.filter((c) => c.productId === p.id).reduce((a, c) => a + c.quantity, 0);
    const open = notice.get(p.id) ?? null;
    return {
      id: p.id, name: p.name, unit: p.unit, minStock: p.minStock, tracking: p.tracking as Tracking, supplier: p.supplier,
      // Recién creado y sin cargar: todavía no se sabe cuánto hay, así que no avisa.
      loaded: p.stocks.length > 0,
      total, used: base.used, state: supplyState(base, now), unitCost: cost.get(p.id) ?? null, coming: onTheWay, notice: open,
      suggested: suggestedOrder({ ...base, coming: onTheWay, reported: open?.source === "PERSON" }, now),
    };
  });
}
export type SupplyRow = Awaited<ReturnType<typeof supplyStates>>[number];

import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { InventoryError, UNITS, assertWithinLimit, cleanLot, cleanQuantity } from "@/lib/inventory/inventory";
import { countIsDue, countMonth, monthName, usedInCount, type Tracking } from "@/lib/inventory/monthly";
import { AuditService } from "@/server/audit/AuditService";
import type { SessionContext } from "@/server/auth/requireSession";
import { syncTaskRules } from "@/server/tareas/rules";
import { addStock, assertManage, chileToday, dayToDate, planOf, warehouseOf } from "./InventoryService";
import { inventoryOwner, ownerOptions } from "./notices";
import { supplyStates } from "./supplyStates";

/** Rediseño fase 5 · El ciclo del mes: contar, calcular, pedir y recibir. */

const audit = (s: SessionContext, action: string, summary: string, entityId: string) =>
  AuditService.record({ clinicId: s.clinicId, actorId: s.userId, module: "configuracion", action, entityType: "inventory", entityId, summary });

/** Después de contar, pedir o recibir, las tareas y avisos quedan al día sin esperar. Si falla, lo hace el barrido diario. */
const refreshTasks = (clinicId: string) => syncTaskRules(clinicId, { force: true, only: ["STOCK_BAJO", "CONTEO_INSUMOS"] }).catch(() => undefined);

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;

export const MonthlyService = {
  // ── Contar ────────────────────────────────────────────────────────────────
  async count(session: SessionContext, now = new Date()) {
    assertManage(session);
    await planOf(session.clinicId);
    const month = countMonth(now);
    const [warehouses, products, current, owner] = await Promise.all([
      prisma.inventoryWarehouse.findMany({ where: { clinicId: session.clinicId, archived: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
      prisma.inventoryProduct.findMany({ where: { clinicId: session.clinicId, archived: false, tracking: "DAILY" }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, stocks: { select: { warehouseId: true, quantity: true } } } }),
      prisma.inventoryCount.findUnique({ where: { clinicId_month: { clinicId: session.clinicId, month } }, include: { lines: true } }),
      inventoryOwner(session.clinicId),
    ]);
    const steps = products.flatMap((p) => {
      const at = warehouses.filter((w) => p.stocks.some((s) => s.warehouseId === w.id && s.quantity > 0) || current?.lines.some((l) => l.productId === p.id && l.warehouseId === w.id));
      return (at.length ? at : warehouses.slice(0, 1)).map((w) => {
        const line = current?.lines.find((l) => l.productId === p.id && l.warehouseId === w.id);
        return { productId: p.id, name: p.name, unit: p.unit, warehouseId: w.id, warehouse: warehouses.length > 1 ? w.name : null, registered: p.stocks.filter((s) => s.warehouseId === w.id).reduce((a, s) => a + s.quantity, 0), counted: line?.counted ?? null, used: line ? usedInCount(line) : null };
      });
    });
    return { month, label: monthName(month), done: current?.status === "DONE", due: current?.status !== "DONE" && steps.length > 0 && countIsDue(now, owner.day), steps };
  },

  /** Guarda un producto contado y deja su stock en lo que hay. Se puede pausar: cada línea queda guardada. */
  async saveCount(session: SessionContext, input: { productId: string; warehouseId: string; counted: number }, now = new Date()) {
    assertManage(session);
    await planOf(session.clinicId);
    const { counted } = input;
    if (!Number.isInteger(counted) || counted < 0 || counted > 100_000) throw new InventoryError("Lo contado tiene que ser un número entero entre 0 y 100.000.");
    const month = countMonth(now);
    const head = await prisma.inventoryCount.upsert({ where: { clinicId_month: { clinicId: session.clinicId, month } }, create: { clinicId: session.clinicId, month, startedById: session.userId }, update: {}, select: { id: true } });
    return prisma.$transaction(async (tx) => {
      const product = await tx.inventoryProduct.findFirst({ where: { id: input.productId, clinicId: session.clinicId, archived: false, tracking: "DAILY" }, select: { id: true } });
      if (!product) throw new InventoryError("No encontramos ese insumo del día a día.", 404);
      const warehouse = await warehouseOf(tx, session.clinicId, input.warehouseId);
      const stocks = await tx.inventoryStock.findMany({ where: { productId: product.id, warehouseId: warehouse.id }, select: { id: true, lotCode: true, quantity: true, expiresAt: true } });
      const had = stocks.reduce((a, s) => a + s.quantity, 0);
      const base = { clinicId: session.clinicId, productId: product.id, warehouseId: warehouse.id, actorId: session.userId, kind: "ADJUST", note: `Conteo de ${monthName(month)}` };
      let missing = had - counted;
      if (missing > 0) {
        // Lo que falta se supone usado desde lo que vence antes.
        for (const s of [...stocks].sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity) || a.quantity - b.quantity)) {
          const take = Math.min(missing, s.quantity);
          if (!take) continue;
          const r = await tx.inventoryStock.updateMany({ where: { id: s.id, quantity: s.quantity }, data: { quantity: s.quantity - take } });
          if (r.count !== 1) throw new InventoryError("El stock cambió mientras guardabas. Vuelve a intentarlo.", 409);
          await tx.inventoryMovement.create({ data: { ...base, quantity: -take, lotCode: s.lotCode } });
          missing -= take;
        }
      } else if (missing < 0) {
        await addStock(tx, product.id, warehouse.id, "", -missing, null);
        await tx.inventoryMovement.create({ data: { ...base, quantity: -missing } });
      } else if (!stocks.length) await addStock(tx, product.id, warehouse.id, "", 0, null);
      const key = { countId_productId_warehouseId: { countId: head.id, productId: product.id, warehouseId: warehouse.id } };
      const before = await tx.inventoryCountLine.findUnique({ where: key });
      // Si se vuelve a contar el mismo mes, se suma lo que entró o salió después del primer conteo.
      const expected = before ? before.expected + (had - before.counted) : had;
      await tx.inventoryCountLine.upsert({ where: key, create: { countId: head.id, productId: product.id, warehouseId: warehouse.id, expected, counted, actorId: session.userId }, update: { expected, counted, actorId: session.userId } });
      return { used: usedInCount({ expected, counted }) };
    });
  },

  async finishCount(session: SessionContext, now = new Date()) {
    const c = await this.count(session, now);
    const left = c.steps.filter((s) => s.counted === null).length;
    if (!c.steps.length) throw new InventoryError("No hay insumos del día a día para contar.", 409);
    if (left) throw new InventoryError(left === 1 ? "Falta contar 1 insumo." : `Faltan ${left} insumos por contar.`, 409);
    const row = await prisma.inventoryCount.update({ where: { clinicId_month: { clinicId: session.clinicId, month: c.month } }, data: { status: "DONE", finishedAt: now }, select: { id: true } });
    await audit(session, "inventory_counted", `Contó los insumos de ${c.label}`, row.id);
    await refreshTasks(session.clinicId);
    return { ok: true };
  },

  // ── Pedir ─────────────────────────────────────────────────────────────────
  async orders(session: SessionContext) {
    assertManage(session);
    const limits = await planOf(session.clinicId);
    const [states, orders, clinic, warehouses, suppliers] = await Promise.all([
      supplyStates(session.clinicId),
      prisma.inventoryOrder.findMany({ where: { clinicId: session.clinicId, status: { in: ["SENT", "RECEIVED"] } }, orderBy: { createdAt: "desc" }, take: 20, include: { lines: { include: { product: { select: { name: true, unit: true, tracking: true } } } } } }),
      prisma.clinic.findUniqueOrThrow({ where: { id: session.clinicId }, select: { name: true } }),
      prisma.inventoryWarehouse.findMany({ where: { clinicId: session.clinicId, archived: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
      prisma.supplier.findMany({ where: { clinicId: session.clinicId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, email: true } }),
    ]);
    return {
      clinic: clinic.name,
      lots: limits.lots,
      warehouses,
      suppliers,
      products: states.map((s) => ({ id: s.id, name: s.name, unit: s.unit, total: s.total, text: s.loaded ? s.state.text : "Sin contar todavía", level: s.state.level, unitCost: s.unitCost, coming: s.coming, suggested: s.suggested, supplierId: s.supplier?.id ?? null, reported: s.notice?.source === "PERSON" })),
      orders: orders.map((o) => ({ id: o.id, supplier: o.supplierName, status: o.status as "SENT" | "RECEIVED", createdAt: o.createdAt.toISOString(), receivedAt: o.receivedAt?.toISOString() ?? null, lines: o.lines.map((l) => ({ id: l.id, name: l.product.name, unit: l.product.unit, tracking: l.product.tracking as Tracking, quantity: l.quantity, received: l.received, unitCost: l.unitCost })) })),
    };
  },

  /** Deja el pedido anotado como «en camino». El mensaje lo envía la persona desde su WhatsApp o correo. */
  async createOrder(session: SessionContext, input: { supplierId: string | null; channel: "WHATSAPP" | "EMAIL" | "PDF"; lines: Array<{ productId: string; quantity: number }> }) {
    assertManage(session);
    await planOf(session.clinicId);
    if (!input.lines.length) throw new InventoryError("Elige al menos un insumo para pedir.");
    const ids = Array.from(new Set(input.lines.map((l) => l.productId)));
    if (ids.length !== input.lines.length) throw new InventoryError("Hay un insumo repetido.");
    const [products, supplier] = await Promise.all([
      prisma.inventoryProduct.count({ where: { id: { in: ids }, clinicId: session.clinicId, archived: false } }),
      input.supplierId ? prisma.supplier.findFirst({ where: { id: input.supplierId, clinicId: session.clinicId }, select: { id: true, name: true } }) : null,
    ]);
    if (products !== ids.length) throw new InventoryError("Uno de los insumos no existe.", 404);
    if (input.supplierId && !supplier) throw new InventoryError("No encontramos ese proveedor.", 404);
    const costs = new Map((await supplyStates(session.clinicId)).map((s) => [s.id, s.unitCost]));
    const row = await prisma.inventoryOrder.create({
      data: { clinicId: session.clinicId, supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? "Sin proveedor", channel: input.channel, createdById: session.userId, lines: { create: input.lines.map((l) => ({ productId: l.productId, quantity: cleanQuantity(l.quantity), unitCost: costs.get(l.productId) ?? null })) } },
      select: { id: true },
    });
    await audit(session, "inventory_ordered", `Preparó un pedido de ${ids.length === 1 ? "1 insumo" : `${ids.length} insumos`} a ${supplier?.name ?? "un proveedor"}`, row.id);
    return row;
  },

  async cancelOrder(session: SessionContext, id: string) {
    assertManage(session);
    const r = await prisma.inventoryOrder.updateMany({ where: { id, clinicId: session.clinicId, status: "SENT" }, data: { status: "CANCELLED" } });
    if (!r.count) throw new InventoryError("Ese pedido ya se recibió o se anuló.", 409);
    await audit(session, "inventory_order_cancelled", "Anuló un pedido de insumos", id);
    return { ok: true };
  },

  // ── Recibir ───────────────────────────────────────────────────────────────
  async receiveOrder(session: SessionContext, id: string, input: { warehouseId: string; expense: boolean; lines: Array<{ id: string; received: number; unitCost?: number | null; lotCode?: string; expiresAt?: string | null }> }) {
    assertManage(session);
    const limits = await planOf(session.clinicId);
    const order = await prisma.inventoryOrder.findFirst({ where: { id, clinicId: session.clinicId }, include: { lines: { include: { product: { select: { name: true } } } } } });
    if (!order) throw new InventoryError("No encontramos ese pedido.", 404);
    const today = chileDateString(new Date());
    const result = await prisma.$transaction(async (tx) => {
      // Se toma el pedido antes de sumar: si dos personas aprietan «Llegó todo», suma una sola vez.
      const claimed = await tx.inventoryOrder.updateMany({ where: { id: order.id, status: "SENT" }, data: { status: "RECEIVED", receivedAt: new Date(), receivedById: session.userId } });
      if (!claimed.count) throw new InventoryError("Ese pedido ya se recibió o se anuló.", 409);
      const warehouse = await warehouseOf(tx, session.clinicId, input.warehouseId);
      let total = 0;
      let units = 0;
      for (const l of order.lines) {
        const got = input.lines.find((x) => x.id === l.id);
        if (!got) throw new InventoryError(`Falta decir cuánto llegó de ${l.product.name}.`);
        if (!Number.isInteger(got.received) || got.received < 0 || got.received > 100_000) throw new InventoryError(`Revisa la cantidad de ${l.product.name}.`);
        const unitCost = got.unitCost ?? null;
        if (unitCost !== null && (!Number.isInteger(unitCost) || unitCost < 0 || unitCost > 100_000_000)) throw new InventoryError(`Revisa el precio de ${l.product.name}.`);
        await tx.inventoryOrderLine.update({ where: { id: l.id }, data: { received: got.received, unitCost } });
        if (!got.received) continue;
        const lotCode = limits.lots ? cleanLot(got.lotCode) : "";
        const expiresAt = limits.lots ? dayToDate(got.expiresAt) : null;
        if (expiresAt && !lotCode) throw new InventoryError(`Para guardar el vencimiento de ${l.product.name} indica también el lote.`);
        if (expiresAt && expiresAt < chileToday()) throw new InventoryError(`${l.product.name} llegó vencido: no lo recibas, o corrige la fecha.`);
        await addStock(tx, l.productId, warehouse.id, lotCode, got.received, expiresAt);
        await tx.inventoryMovement.create({ data: { clinicId: session.clinicId, productId: l.productId, warehouseId: warehouse.id, actorId: session.userId, kind: "IN", quantity: got.received, unitCost, lotCode, note: `Pedido a ${order.supplierName}`.slice(0, 200) } });
        total += got.received * (unitCost ?? 0);
        units += got.received;
      }
      let expenseId: string | null = null;
      if (input.expense && total > 0) {
        const category = await tx.expenseCategory.findFirst({ where: { clinicId: session.clinicId, active: true, name: { contains: "insumo", mode: "insensitive" } }, select: { id: true } });
        const e = await tx.expense.create({ data: { clinicId: session.clinicId, supplierId: order.supplierId, categoryId: category?.id ?? null, description: `Insumos · ${order.supplierName}`.slice(0, 200), amount: total, date: today, status: "PENDING", createdById: session.userId }, select: { id: true } });
        expenseId = e.id;
        await tx.inventoryOrder.update({ where: { id: order.id }, data: { expenseId } });
      }
      return { total, units, expenseId };
    });
    await audit(session, "inventory_received", `Recibió un pedido de ${order.supplierName}${result.expenseId ? ` y dejó el gasto por pagar ($${result.total.toLocaleString("es-CL")})` : ""}`, order.id);
    await refreshTasks(session.clinicId);
    return result;
  },

  // ── Partir y ajustes ──────────────────────────────────────────────────────
  /** Crea de una vez los insumos marcados. Los que ya existen se saltan. */
  async start(session: SessionContext, items: Array<{ name: string; unit: string; minStock: number; tracking?: Tracking }>) {
    assertManage(session);
    const limits = await planOf(session.clinicId);
    const have = await prisma.inventoryProduct.findMany({ where: { clinicId: session.clinicId, archived: false }, select: { name: true } });
    const names = new Set(have.map((h) => h.name.toLowerCase()));
    const fresh = items.filter((i) => !names.has(i.name.trim().toLowerCase()) && names.add(i.name.trim().toLowerCase()));
    if (!fresh.length) return { created: 0 };
    // El tope se revisa con el último: si no caben todos, no se crea ninguno.
    assertWithinLimit("products", limits.plan, have.length + fresh.length - 1);
    const r = await prisma.inventoryProduct.createMany({ data: fresh.map((i) => ({ clinicId: session.clinicId, name: i.name.trim().slice(0, 100), unit: (UNITS as readonly string[]).includes(i.unit) ? i.unit : "unidad", minStock: Math.min(100_000, Math.max(0, Math.trunc(i.minStock))), tracking: i.tracking ?? "DAILY" })), skipDuplicates: true });
    await audit(session, "inventory_started", `Agregó ${r.count} insumos a la lista`, session.clinicId);
    return { created: r.count };
  },

  async settings(session: SessionContext) {
    assertManage(session);
    const [{ owner, day }, people] = await Promise.all([inventoryOwner(session.clinicId), ownerOptions(session.clinicId)]);
    return { ownerId: owner?.id ?? null, day, people, canEdit: isAdmin(session) };
  },

  async saveSettings(session: SessionContext, input: { ownerId: string | null; day: number }) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: esto lo define Administración.");
    if (!Number.isInteger(input.day) || input.day < 1 || input.day > 28) throw new InventoryError("Elige un día entre 1 y 28.");
    if (input.ownerId && !(await ownerOptions(session.clinicId)).some((p) => p.id === input.ownerId)) throw new InventoryError("Esa persona necesita el permiso Inventario.", 409);
    const data = { inventoryOwnerId: input.ownerId, inventoryCountDay: input.day };
    await prisma.clinicSettings.upsert({ where: { clinicId: session.clinicId }, create: { clinicId: session.clinicId, ...data }, update: data });
    await audit(session, "inventory_settings", "Cambió quién se encarga del inventario o el día del conteo", session.clinicId);
    await refreshTasks(session.clinicId);
    return { ok: true };
  },

  async addSupplier(session: SessionContext, input: { name: string; phone?: string | null; email?: string | null }) {
    assertManage(session);
    const name = input.name.trim().slice(0, 120);
    if (!name) throw new InventoryError("Escribe el nombre del proveedor.");
    const data = { phone: input.phone?.trim() || null, email: input.email?.trim() || null };
    const select = { id: true, name: true, phone: true, email: true };
    const found = await prisma.supplier.findFirst({ where: { clinicId: session.clinicId, name: { equals: name, mode: "insensitive" } }, select });
    if (found) return prisma.supplier.update({ where: { id: found.id }, data: { active: true, phone: data.phone ?? found.phone, email: data.email ?? found.email }, select });
    return prisma.supplier.create({ data: { clinicId: session.clinicId, name, ...data }, select });
  },
};

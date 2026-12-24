import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { hasPermission } from "@/lib/permissions";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { getEntitlements, requireFeature } from "@/server/plans/EntitlementsService";
import {
  INVENTORY_LIMITS,
  InventoryError,
  MOVEMENT_LABEL,
  UNITS,
  allocateFefo,
  assertWithinLimit,
  cleanLot,
  cleanQuantity,
  expiryState,
  stockLevel,
  type MovementKind,
} from "@/lib/inventory/inventory";
import type { Tracking } from "@/lib/inventory/monthly";
import { supplyStates } from "./supplyStates";

/**
 * F-020 · Inventario por sede: bodegas, productos, existencias (por lote si el plan los incluye), movimientos e insumos
 * por tratamiento. Cada cambio de existencia va con su movimiento en la misma transacción, y las salidas descuentan
 * con una actualización condicionada (nunca deja stock negativo aunque dos personas descuenten a la vez).
 *
 * Permisos: ver y administrar = permiso «Inventario» (Administración siempre). Descontar insumos de un tratamiento
 * también lo puede hacer quien atiende (permiso de ficha clínica).
 */

export type Tx = Prisma.TransactionClient;

const can = (s: SessionContext, p: "INVENTARIO" | "CLINICAL_VISITS") => hasPermission(s.role, s.permissions, p, s.isSuperAdmin);
export const inventoryAccess = (s: SessionContext) => ({
  manage: can(s, "INVENTARIO"),
  consume: can(s, "INVENTARIO") || can(s, "CLINICAL_VISITS"),
  view: can(s, "INVENTARIO") || can(s, "CLINICAL_VISITS"),
});

export function assertManage(s: SessionContext) {
  if (!inventoryAccess(s).manage) throw new Error("Acceso denegado: necesitas el permiso Inventario.");
}

/** Fecha de hoy en Chile, a mediodía UTC (igual que se guardan los vencimientos). */
export const chileToday = () => new Date(`${chileDateString(new Date())}T12:00:00.000Z`);
export const dayToDate = (day: string | null | undefined) => {
  if (!day) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new InventoryError("La fecha de vencimiento no es válida.");
  return new Date(`${day}T12:00:00.000Z`);
};

const cleanText = (v: unknown, max: number, field: string, required = false) => {
  const t = typeof v === "string" ? v.trim() : "";
  if (required && !t) throw new InventoryError(`Completa ${field}.`);
  if (t.length > max) throw new InventoryError(`${field[0].toUpperCase()}${field.slice(1)} puede tener hasta ${max} caracteres.`);
  return t;
};

export async function planOf(clinicId: string) {
  await requireFeature(clinicId, "inventory");
  const e = await getEntitlements(clinicId);
  return { plan: e.planKey, ...INVENTORY_LIMITS[e.planKey] };
}

export async function warehouseOf(tx: Tx | typeof prisma, clinicId: string, id: string) {
  const w = await tx.inventoryWarehouse.findFirst({ where: { id, clinicId, archived: false }, select: { id: true, name: true } });
  if (!w) throw new InventoryError("No encontramos esa bodega.", 404);
  return w;
}
async function productOf(tx: Tx | typeof prisma, clinicId: string, id: string) {
  const p = await tx.inventoryProduct.findFirst({ where: { id, clinicId }, select: { id: true, name: true, unit: true, archived: true } });
  if (!p) throw new InventoryError("No encontramos ese producto.", 404);
  return p;
}

/** Suma a una existencia (la crea si no existe). */
export async function addStock(tx: Tx, productId: string, warehouseId: string, lotCode: string, quantity: number, expiresAt: Date | null) {
  await tx.inventoryStock.upsert({
    where: { productId_warehouseId_lotCode: { productId, warehouseId, lotCode } },
    create: { productId, warehouseId, lotCode, quantity, expiresAt },
    update: { quantity: { increment: quantity }, ...(expiresAt ? { expiresAt } : {}) },
  });
}

/** Resta de una existencia sin dejarla negativa (si otro la tocó entretanto, falla en vez de pasar de largo). */
async function takeStock(tx: Tx, stockId: string, quantity: number) {
  const r = await tx.inventoryStock.updateMany({ where: { id: stockId, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
  if (r.count !== 1) throw new InventoryError("El stock cambió mientras guardabas. Vuelve a intentarlo.", 409);
}

/** Saca `quantity` de un producto en una bodega: del lote indicado o, si no se indica, primero lo que vence antes. */
async function takeFromWarehouse(tx: Tx, productId: string, warehouseId: string, quantity: number, lotCode: string | null) {
  const stocks = await tx.inventoryStock.findMany({ where: { productId, warehouseId }, select: { id: true, lotCode: true, expiresAt: true, quantity: true } });
  if (lotCode !== null) {
    const s = stocks.find((x) => x.lotCode === lotCode);
    if (!s || s.quantity < quantity) throw new InventoryError(`En ese lote hay ${s?.quantity ?? 0}.`, 409);
    await takeStock(tx, s.id, quantity);
    return [{ lotCode, take: quantity, expiresAt: s.expiresAt }];
  }
  const plan = allocateFefo(stocks, quantity, chileToday());
  for (const p of plan) await takeStock(tx, p.id, p.take);
  return plan.map((p) => ({ lotCode: p.lotCode, take: p.take, expiresAt: stocks.find((s) => s.id === p.id)?.expiresAt ?? null }));
}

export type MovementInput =
  | { kind: "IN"; productId: string; warehouseId: string; quantity: number; unitCost?: number | null; lotCode?: string; expiresAt?: string | null; note?: string }
  | { kind: "OUT"; productId: string; warehouseId: string; quantity: number; lotCode?: string | null; note?: string }
  | { kind: "ADJUST"; productId: string; warehouseId: string; counted: number; lotCode?: string; note?: string }
  | { kind: "TRANSFER"; productId: string; warehouseId: string; toWarehouseId: string; quantity: number; note?: string };

export const InventoryService = {
  /** Todo lo de la pantalla: bodegas, productos con su stock por bodega y lote, topes del plan y permisos. */
  async overview(session: SessionContext) {
    if (!inventoryAccess(session).view) throw new Error("Acceso denegado: necesitas el permiso Inventario.");
    const limits = await planOf(session.clinicId);
    const today = chileToday();
    // La primera vez se crea la bodega principal, para que se pueda empezar a cargar stock de inmediato.
    if (inventoryAccess(session).manage && (await prisma.inventoryWarehouse.count({ where: { clinicId: session.clinicId } })) === 0) {
      await prisma.inventoryWarehouse.create({ data: { clinicId: session.clinicId, name: "Bodega principal" } }).catch(() => null);
    }
    const [warehouses, products, states, suppliers] = await Promise.all([
      prisma.inventoryWarehouse.findMany({ where: { clinicId: session.clinicId, archived: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
      prisma.inventoryProduct.findMany({
        where: { clinicId: session.clinicId, archived: false },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          sku: true,
          category: true,
          unit: true,
          minStock: true,
          tracking: true,
          supplierId: true,
          stocks: { where: { quantity: { gt: 0 } }, select: { warehouseId: true, lotCode: true, expiresAt: true, quantity: true }, orderBy: { expiresAt: "asc" } },
          supplies: { select: { quantity: true, treatment: { select: { id: true, name: true } } } },
        },
      }),
      supplyStates(session.clinicId),
      prisma.supplier.findMany({ where: { clinicId: session.clinicId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, email: true } }),
    ]);
    const stateOf = new Map(states.map((s) => [s.id, s]));
    const items = products.map((p) => {
      const total = p.stocks.reduce((n, s) => n + s.quantity, 0);
      const lots = p.stocks.map((s) => ({ ...s, expiresAt: s.expiresAt ? s.expiresAt.toISOString().slice(0, 10) : null, expiry: expiryState(s.expiresAt, today) }));
      const nextExpiry = lots.find((l) => l.expiresAt)?.expiresAt ?? null;
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category,
        unit: p.unit,
        minStock: p.minStock,
        total,
        level: stockLevel(total, p.minStock),
        tracking: p.tracking as Tracking,
        supplierId: p.supplierId,
        // Para cuántos días alcanza, cuánto vale lo que hay y si alguien avisó que se acaba.
        state: stateOf.get(p.id)?.state ?? null,
        unitCost: stateOf.get(p.id)?.unitCost ?? null,
        reported: stateOf.get(p.id)?.notice?.source === "PERSON",
        lots,
        nextExpiry,
        expiredQty: lots.filter((l) => l.expiry === "expired").reduce((n, l) => n + l.quantity, 0),
        soonQty: lots.filter((l) => l.expiry === "soon").reduce((n, l) => n + l.quantity, 0),
        supplies: p.supplies.map((s) => ({ treatmentId: s.treatment.id, treatmentName: s.treatment.name, quantity: s.quantity })),
      };
    });
    return {
      warehouses,
      items,
      suppliers: inventoryAccess(session).manage ? suppliers : [],
      isAdmin: session.role === "ADMIN" || session.isSuperAdmin === true,
      limits: { plan: limits.plan, warehouses: limits.warehouses, products: limits.products, lots: limits.lots },
      can: inventoryAccess(session),
      units: UNITS,
    };
  },

  async movements(session: SessionContext, opts: { productId?: string; take?: number } = {}) {
    if (!inventoryAccess(session).view) throw new Error("Acceso denegado: necesitas el permiso Inventario.");
    const rows = await prisma.inventoryMovement.findMany({
      where: { clinicId: session.clinicId, ...(opts.productId ? { productId: opts.productId } : {}) },
      orderBy: { createdAt: "desc" },
      take: Math.min(opts.take ?? 100, 300),
      select: {
        id: true,
        kind: true,
        quantity: true,
        lotCode: true,
        unitCost: true,
        note: true,
        transferGroup: true,
        createdAt: true,
        product: { select: { name: true, unit: true } },
        warehouse: { select: { name: true } },
        actor: { select: { name: true } },
        patientId: true,
      },
    });
    // A quién se le aplicó: solo para quien puede ver pacientes.
    const seesPatients = hasPermission(session.role, session.permissions, "PATIENTS", session.isSuperAdmin);
    const patientIds = seesPatients ? Array.from(new Set(rows.flatMap((r) => (r.patientId ? [r.patientId] : [])))) : [];
    const patients = new Map((patientIds.length ? await prisma.patient.findMany({ where: { id: { in: patientIds }, clinicId: session.clinicId }, select: { id: true, firstName: true, lastName: true } }) : []).map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
    return rows.map((m) => ({
      id: m.id,
      kind: m.kind as MovementKind,
      label: MOVEMENT_LABEL[m.kind as MovementKind] ?? m.kind,
      quantity: m.quantity,
      lotCode: m.lotCode || null,
      unitCost: m.unitCost,
      note: m.note,
      createdAt: m.createdAt.toISOString(),
      product: m.product.name,
      unit: m.product.unit,
      warehouse: m.warehouse.name,
      actor: m.actor.name,
      patient: m.patientId ? patients.get(m.patientId) ?? null : null,
    }));
  },

  async createWarehouse(session: SessionContext, input: { name: string }) {
    assertManage(session);
    const limits = await planOf(session.clinicId);
    const used = await prisma.inventoryWarehouse.count({ where: { clinicId: session.clinicId, archived: false } });
    assertWithinLimit("warehouses", limits.plan, used);
    const name = cleanText(input.name, 60, "el nombre de la bodega", true);
    try {
      return await prisma.inventoryWarehouse.create({ data: { clinicId: session.clinicId, name }, select: { id: true, name: true } });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw new InventoryError("Ya hay una bodega con ese nombre.", 409);
      throw e;
    }
  },

  /** Archivar una bodega solo si está vacía (lo que tiene se traslada antes). */
  async archiveWarehouse(session: SessionContext, id: string) {
    assertManage(session);
    const w = await warehouseOf(prisma, session.clinicId, id);
    const left = await prisma.inventoryStock.aggregate({ where: { warehouseId: w.id }, _sum: { quantity: true } });
    if ((left._sum.quantity ?? 0) > 0) throw new InventoryError("La bodega todavía tiene stock: trasládalo o dale salida antes de archivarla.", 409);
    await prisma.inventoryWarehouse.update({ where: { id: w.id }, data: { archived: true, name: `${w.name} (archivada ${randomBytes(2).toString("hex")})` } });
    return { ok: true };
  },

  async saveProduct(session: SessionContext, id: string | null, input: { name: string; sku?: string | null; category?: string | null; unit?: string; minStock?: number; tracking?: Tracking; supplierId?: string | null }) {
    assertManage(session);
    const limits = await planOf(session.clinicId);
    const data = {
      name: cleanText(input.name, 100, "el nombre del producto", true),
      sku: cleanText(input.sku, 40, "el código") || null,
      category: cleanText(input.category, 40, "la categoría") || null,
      unit: (UNITS as readonly string[]).includes(input.unit ?? "") ? (input.unit as string) : "unidad",
      minStock: input.minStock === undefined ? 0 : Number.isInteger(input.minStock) && input.minStock >= 0 && input.minStock <= 100_000 ? input.minStock : -1,
    };
    if (input.supplierId && !(await prisma.supplier.count({ where: { id: input.supplierId, clinicId: session.clinicId } }))) throw new InventoryError("No encontramos ese proveedor.", 404);
    const extra = { ...(input.tracking ? { tracking: input.tracking } : {}), ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}) };
    if (data.minStock < 0) throw new InventoryError("El stock mínimo tiene que ser un número entero entre 0 y 100.000.");
    try {
      if (id) {
        const cur = await productOf(prisma, session.clinicId, id);
        return await prisma.inventoryProduct.update({ where: { id: cur.id }, data: { ...data, ...extra }, select: { id: true } });
      }
      const used = await prisma.inventoryProduct.count({ where: { clinicId: session.clinicId, archived: false } });
      assertWithinLimit("products", limits.plan, used);
      const p = await prisma.inventoryProduct.create({ data: { ...data, ...extra, clinicId: session.clinicId }, select: { id: true } });
      await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "inventory_product_created", entityType: "inventory_product", entityId: p.id, summary: `Creó el producto «${data.name}» en Inventario` });
      return p;
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw new InventoryError("Ya hay un producto con ese nombre.", 409);
      throw e;
    }
  },

  /** Archivar no borra su historial; deja de aparecer y no cuenta para el tope del plan. */
  async archiveProduct(session: SessionContext, id: string) {
    assertManage(session);
    const p = await productOf(prisma, session.clinicId, id);
    await prisma.$transaction([
      prisma.treatmentSupply.deleteMany({ where: { productId: p.id } }),
      prisma.inventoryProduct.update({ where: { id: p.id }, data: { archived: true, name: `${p.name} (archivado ${randomBytes(2).toString("hex")})` } }),
    ]);
    return { ok: true };
  },

  /** Registra un movimiento y cambia la existencia en la misma transacción. */
  async move(session: SessionContext, input: MovementInput) {
    const access = inventoryAccess(session);
    if (input.kind === "OUT" ? !access.consume : !access.manage) throw new Error("Acceso denegado: necesitas el permiso Inventario.");
    const limits = await planOf(session.clinicId);
    const note = cleanText(input.note, 200, "la nota") || null;
    return prisma.$transaction(async (tx) => {
      const product = await productOf(tx, session.clinicId, input.productId);
      if (product.archived) throw new InventoryError("Ese producto está archivado.", 409);
      const warehouse = await warehouseOf(tx, session.clinicId, input.warehouseId);
      const base = { clinicId: session.clinicId, productId: product.id, actorId: session.userId, note };

      if (input.kind === "IN") {
        const quantity = cleanQuantity(input.quantity);
        const lotCode = limits.lots ? cleanLot(input.lotCode) : "";
        const expiresAt = limits.lots ? dayToDate(input.expiresAt) : null;
        if (expiresAt && !lotCode) throw new InventoryError("Para guardar el vencimiento indica también el lote.");
        const unitCost = input.unitCost == null ? null : Number.isInteger(input.unitCost) && input.unitCost >= 0 && input.unitCost <= 100_000_000 ? input.unitCost : -1;
        if (unitCost === -1) throw new InventoryError("El costo unitario tiene que ser un monto entero en pesos.");
        await addStock(tx, product.id, warehouse.id, lotCode, quantity, expiresAt);
        await tx.inventoryMovement.create({ data: { ...base, warehouseId: warehouse.id, kind: "IN", quantity, unitCost, lotCode } });
        return { moved: quantity };
      }

      if (input.kind === "OUT") {
        const quantity = cleanQuantity(input.quantity);
        const lot = input.lotCode == null || input.lotCode === "" ? null : cleanLot(input.lotCode);
        const taken = await takeFromWarehouse(tx, product.id, warehouse.id, quantity, lot);
        for (const t of taken) await tx.inventoryMovement.create({ data: { ...base, warehouseId: warehouse.id, kind: "OUT", quantity: -t.take, lotCode: t.lotCode } });
        return { moved: quantity };
      }

      if (input.kind === "ADJUST") {
        const counted = Number(input.counted);
        if (!Number.isInteger(counted) || counted < 0 || counted > 100_000) throw new InventoryError("Lo contado tiene que ser un número entero entre 0 y 100.000.");
        const lotCode = limits.lots ? cleanLot(input.lotCode) : "";
        const cur = await tx.inventoryStock.findUnique({ where: { productId_warehouseId_lotCode: { productId: product.id, warehouseId: warehouse.id, lotCode } } });
        const diff = counted - (cur?.quantity ?? 0);
        if (diff === 0) throw new InventoryError("Lo contado es igual a lo registrado: no hay nada que ajustar.");
        if (!note) throw new InventoryError("Escribe por qué cambia (por ejemplo, «conteo de fin de mes» o «se quebró un frasco»).");
        if (cur) {
          // Condicionado a la cantidad leída: si alguien movió el stock entretanto, falla y se vuelve a contar.
          const r = await tx.inventoryStock.updateMany({ where: { id: cur.id, quantity: cur.quantity }, data: { quantity: counted } });
          if (r.count !== 1) throw new InventoryError("El stock cambió mientras guardabas. Vuelve a intentarlo.", 409);
        } else {
          await tx.inventoryStock.create({ data: { productId: product.id, warehouseId: warehouse.id, lotCode, quantity: counted } });
        }
        await tx.inventoryMovement.create({ data: { ...base, warehouseId: warehouse.id, kind: "ADJUST", quantity: diff, lotCode } });
        return { moved: diff };
      }

      // TRANSFER: sale de una bodega (primero lo que vence antes) y entra a la otra con el mismo lote y vencimiento.
      const quantity = cleanQuantity(input.quantity);
      const to = await warehouseOf(tx, session.clinicId, input.toWarehouseId);
      if (to.id === warehouse.id) throw new InventoryError("Elige una bodega de destino distinta.");
      const group = randomBytes(8).toString("hex");
      const taken = await takeFromWarehouse(tx, product.id, warehouse.id, quantity, null);
      for (const t of taken) {
        await addStock(tx, product.id, to.id, t.lotCode, t.take, t.expiresAt);
        await tx.inventoryMovement.create({ data: { ...base, warehouseId: warehouse.id, kind: "TRANSFER", quantity: -t.take, lotCode: t.lotCode, transferGroup: group, note: note ?? `A ${to.name}` } });
        await tx.inventoryMovement.create({ data: { ...base, warehouseId: to.id, kind: "TRANSFER", quantity: t.take, lotCode: t.lotCode, transferGroup: group, note: note ?? `Desde ${warehouse.name}` } });
      }
      return { moved: quantity };
    });
  },

  /** Insumos que usa un tratamiento por sesión (reemplaza la lista completa). */
  async setTreatmentSupplies(session: SessionContext, treatmentId: string, lines: { productId: string; quantity: number }[]) {
    assertManage(session);
    await planOf(session.clinicId);
    const t = await prisma.treatment.findFirst({ where: { id: treatmentId, clinicId: session.clinicId }, select: { id: true } });
    if (!t) throw new InventoryError("No encontramos ese tratamiento.", 404);
    if (lines.length > 30) throw new InventoryError("Un tratamiento puede tener hasta 30 insumos.");
    const ids = Array.from(new Set(lines.map((l) => l.productId)));
    if (ids.length !== lines.length) throw new InventoryError("Hay un insumo repetido.");
    const ok = await prisma.inventoryProduct.count({ where: { id: { in: ids }, clinicId: session.clinicId, archived: false } });
    if (ok !== ids.length) throw new InventoryError("Uno de los insumos no existe.", 404);
    const clean = lines.map((l) => ({ productId: l.productId, quantity: cleanQuantity(l.quantity, "La cantidad por sesión") }));
    await prisma.$transaction([prisma.treatmentSupply.deleteMany({ where: { treatmentId: t.id } }), prisma.treatmentSupply.createMany({ data: clean.map((l) => ({ ...l, treatmentId: t.id })) })]);
    return { ok: true };
  },

  async treatmentSupplies(session: SessionContext) {
    if (!inventoryAccess(session).view) throw new Error("Acceso denegado: necesitas el permiso Inventario.");
    const rows = await prisma.treatment.findMany({
      where: { clinicId: session.clinicId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, supplies: { select: { quantity: true, product: { select: { id: true, name: true, unit: true } } } } },
    });
    return rows.map((t) => ({ id: t.id, name: t.name, supplies: t.supplies.map((s) => ({ productId: s.product.id, name: s.product.name, unit: s.product.unit, quantity: s.quantity })) }));
  },

  /** Descuenta de una vez los insumos de `sessions` sesiones de un tratamiento (todo o nada). */
  async consumeTreatment(session: SessionContext, input: { treatmentId: string; warehouseId: string; sessions?: number; note?: string; patientId?: string | null }) {
    if (!inventoryAccess(session).consume) throw new Error("Acceso denegado: necesitas el permiso Inventario o el de ficha clínica.");
    await planOf(session.clinicId);
    const sessions = cleanQuantity(input.sessions ?? 1, "La cantidad de sesiones");
    if (sessions > 50) throw new InventoryError("Puedes descontar hasta 50 sesiones de una vez.");
    const t = await prisma.treatment.findFirst({
      where: { id: input.treatmentId, clinicId: session.clinicId },
      select: { id: true, name: true, supplies: { select: { productId: true, quantity: true, product: { select: { archived: true, name: true } } } } },
    });
    if (!t) throw new InventoryError("No encontramos ese tratamiento.", 404);
    const lines = t.supplies.filter((s) => !s.product.archived);
    if (!lines.length) throw new InventoryError("Ese tratamiento no tiene insumos configurados.", 409);
    if (input.patientId && !(await prisma.patient.count({ where: { id: input.patientId, clinicId: session.clinicId } }))) throw new InventoryError("No encontramos a ese paciente.", 404);
    const note = cleanText(input.note, 200, "la nota") || `${t.name}${sessions > 1 ? ` × ${sessions}` : ""}`;
    return prisma.$transaction(async (tx) => {
      const warehouse = await warehouseOf(tx, session.clinicId, input.warehouseId);
      for (const l of lines) {
        const taken = await takeFromWarehouse(tx, l.productId, warehouse.id, l.quantity * sessions, null).catch((e) => {
          if (e instanceof InventoryError) throw new InventoryError(`Falta ${l.product.name} para ${t.name}. ${e.message.replace(/^No alcanza: h/, "H")} No se descontó nada.`, 409);
          throw e;
        });
        for (const x of taken) {
          await tx.inventoryMovement.create({
            data: { clinicId: session.clinicId, productId: l.productId, warehouseId: warehouse.id, actorId: session.userId, kind: "OUT", quantity: -x.take, lotCode: x.lotCode, treatmentId: t.id, patientId: input.patientId ?? null, note },
          });
        }
      }
      return { products: lines.length };
    });
  },

  /** Para la regla de Tareas: productos con stock bajo o agotado y lotes vencidos o por vencer. */
  async alerts(clinicId: string) {
    const today = chileToday();
    const products = await prisma.inventoryProduct.findMany({
      where: { clinicId, archived: false },
      select: { id: true, name: true, unit: true, minStock: true, stocks: { select: { quantity: true, lotCode: true, expiresAt: true } } },
    });
    const low: { id: string; name: string; total: number; minStock: number; level: "low" | "out" }[] = [];
    const expiring: { id: string; name: string; lotCode: string; expiresAt: string; quantity: number; state: "expired" | "soon" }[] = [];
    for (const p of products) {
      const total = p.stocks.reduce((n, s) => n + s.quantity, 0);
      const level = stockLevel(total, p.minStock);
      if (p.minStock > 0 && level !== "ok") low.push({ id: p.id, name: p.name, total, minStock: p.minStock, level });
      for (const s of p.stocks) {
        const st = expiryState(s.expiresAt, today);
        if (s.quantity > 0 && (st === "expired" || st === "soon")) expiring.push({ id: p.id, name: p.name, lotCode: s.lotCode, expiresAt: s.expiresAt!.toISOString().slice(0, 10), quantity: s.quantity, state: st });
      }
    }
    return { low, expiring };
  },
};

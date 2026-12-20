/**
 * F-020 · Reglas puras del inventario (sin base): topes por plan, estado del stock, vencimientos y de qué lotes sale
 * una salida (primero el que vence antes). `InventoryService` las usa dentro de sus transacciones.
 */
import type { PlanKey } from "@/lib/plans/catalog";

export class InventoryError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

/** Lo que promete el catálogo de planes («1 bodega · 50 productos», «3 bodegas · 500 productos», «Ilimitado, con lotes y vencimientos»). */
export const INVENTORY_LIMITS: Record<PlanKey, { warehouses: number | null; products: number | null; lots: boolean }> = {
  esencial: { warehouses: 1, products: 50, lots: false },
  consulta: { warehouses: 1, products: 50, lots: false },
  plus: { warehouses: 3, products: 500, lots: false },
  total: { warehouses: null, products: null, lots: true },
};

export const MOVEMENT_KINDS = ["IN", "OUT", "ADJUST", "TRANSFER"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  IN: "Entrada",
  OUT: "Salida",
  ADJUST: "Ajuste por conteo",
  TRANSFER: "Traslado",
};

export const UNITS = ["unidad", "caja", "frasco", "ampolla", "jeringa", "par", "ml", "g", "sobre", "rollo"] as const;

/** Días antes del vencimiento en que un lote se avisa como «por vencer». */
export const EXPIRY_WARNING_DAYS = 30;
/** Máximo por movimiento (evita errores de tipeo como 10000 en vez de 100). */
export const MAX_QUANTITY = 100_000;

export type StockLevel = "ok" | "low" | "out";

/** Estado del stock total de un producto frente a su mínimo. Con mínimo 0 nunca está «bajo», solo «agotado». */
export function stockLevel(total: number, minStock: number): StockLevel {
  if (total <= 0) return "out";
  if (minStock > 0 && total <= minStock) return "low";
  return "ok";
}

export type ExpiryState = "expired" | "soon" | "ok" | null;

/** Estado de un vencimiento (fecha de Chile, día completo): vencido desde el día siguiente a la fecha. */
export function expiryState(expiresAt: Date | null, today: Date, warnDays = EXPIRY_WARNING_DAYS): ExpiryState {
  if (!expiresAt) return null;
  const day = (d: Date) => Math.floor(d.getTime() / 86_400_000);
  const left = day(expiresAt) - day(today);
  if (left < 0) return "expired";
  if (left <= warnDays) return "soon";
  return "ok";
}

export type LotStock = { id: string; lotCode: string; expiresAt: Date | null; quantity: number };

/**
 * De qué existencias sale `quantity`: primero lo que vence antes (FEFO), después lo sin vencimiento y, a igual fecha, el
 * lote más chico (para no dejar restos). Los vencidos no se usan solos: hay que sacarlos indicando el lote. Lanza si no alcanza.
 */
export function allocateFefo(stocks: LotStock[], quantity: number, today: Date): { id: string; lotCode: string; take: number }[] {
  if (!Number.isInteger(quantity) || quantity <= 0) throw new InventoryError("La cantidad tiene que ser un número entero mayor que 0.");
  const usable = stocks
    .filter((s) => s.quantity > 0 && expiryState(s.expiresAt, today) !== "expired")
    .sort((a, b) => {
      const ta = a.expiresAt ? a.expiresAt.getTime() : Number.POSITIVE_INFINITY;
      const tb = b.expiresAt ? b.expiresAt.getTime() : Number.POSITIVE_INFINITY;
      return ta - tb || a.quantity - b.quantity || a.lotCode.localeCompare(b.lotCode);
    });
  const available = usable.reduce((n, s) => n + s.quantity, 0);
  if (available < quantity) {
    const expired = stocks.filter((s) => s.quantity > 0 && expiryState(s.expiresAt, today) === "expired").reduce((n, s) => n + s.quantity, 0);
    throw new InventoryError(
      `No alcanza: hay ${available} disponibles${expired ? ` (y ${expired} vencidos, que se sacan eligiendo su lote)` : ""}.`,
      409,
    );
  }
  const out: { id: string; lotCode: string; take: number }[] = [];
  let left = quantity;
  for (const s of usable) {
    if (left === 0) break;
    const take = Math.min(left, s.quantity);
    out.push({ id: s.id, lotCode: s.lotCode, take });
    left -= take;
  }
  return out;
}

/** Cantidad válida de un movimiento (entera, positiva y razonable). */
export function cleanQuantity(v: unknown, field = "La cantidad"): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new InventoryError(`${field} tiene que ser un número entero mayor que 0.`);
  if (n > MAX_QUANTITY) throw new InventoryError(`${field} puede ser como máximo ${MAX_QUANTITY.toLocaleString("es-CL")}.`);
  return n;
}

/** Lote limpio: sin espacios al borde, mayúsculas, hasta 40 caracteres. */
export function cleanLot(v: unknown): string {
  const t = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (t.length > 40) throw new InventoryError("El lote puede tener hasta 40 caracteres.");
  return t;
}

/** Revisa el tope del plan antes de crear una bodega o un producto. */
export function assertWithinLimit(kind: "warehouses" | "products", plan: PlanKey, used: number) {
  const max = INVENTORY_LIMITS[plan][kind];
  if (max !== null && used >= max) {
    const what = kind === "warehouses" ? (max === 1 ? "1 bodega" : `${max} bodegas`) : `${max} productos`;
    throw new InventoryError(`Tu plan incluye hasta ${what}. Para más, revisa tu plan en Configuración › Plan.`, 409);
  }
}

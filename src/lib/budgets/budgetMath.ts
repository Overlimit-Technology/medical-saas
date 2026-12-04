/**
 * GC08 · Cálculo de un presupuesto, sin base de datos: montos en pesos enteros (CLP), descuento por ítem y
 * descuento general repartido entre los ítems (así la aceptación por etapas cobra lo justo), y estados.
 */

export type BudgetDiscount = { kind: "PERCENT" | "AMOUNT"; value: number; reason: string };

export type BudgetLineInput = {
  treatmentId?: string | null;
  stage?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: BudgetDiscount | null;
};

export type BudgetLine = {
  treatmentId: string | null;
  stage: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  gross: number;
  /** Descuento del ítem más su parte del descuento general. */
  discountAmount: number;
  total: number;
};

export type BudgetTotals = { lines: BudgetLine[]; subtotal: number; discountTotal: number; total: number; discountPercent: number };

export class BudgetMathError extends Error {}

export const MAX_BUDGET_LINES = 60;
const MAX_UNIT_PRICE = 100_000_000;

const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : NaN);

/** Monto de un descuento sobre una base. Exige motivo; el porcentaje va de 1 a 100 y el monto no supera la base. */
export function discountAmountOf(base: number, d: BudgetDiscount | null | undefined): number {
  if (!d) return 0;
  const value = whole(d.value);
  if (!Number.isFinite(value) || value <= 0) throw new BudgetMathError("El descuento no es válido.");
  if (!d.reason || !d.reason.trim()) throw new BudgetMathError("Escribe el motivo del descuento.");
  if (d.kind === "PERCENT") {
    if (value > 100) throw new BudgetMathError("El descuento no puede superar el 100 %.");
    return Math.round((base * value) / 100);
  }
  if (d.kind !== "AMOUNT") throw new BudgetMathError("El descuento no es válido.");
  if (value > base) throw new BudgetMathError("El descuento no puede ser mayor que el monto.");
  return value;
}

/**
 * Reparte un monto entre partes proporcionales a sus pesos, en enteros y sin perder pesos: la diferencia del
 * redondeo va a las partes con mayor resto.
 */
export function spread(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((a, w) => a + w, 0);
  if (amount <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (amount * w) / sum);
  const out = raw.map((r) => Math.floor(r));
  let left = amount - out.reduce((a, x) => a + x, 0);
  const order = raw.map((r, i) => ({ i, rest: r - Math.floor(r) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i] += 1;
  return out;
}

/** Calcula las líneas y los totales. Valida cantidades, precios y descuentos. */
export function computeBudget(inputs: BudgetLineInput[], globalDiscount?: BudgetDiscount | null): BudgetTotals {
  if (!inputs.length) throw new BudgetMathError("Agrega al menos un ítem al presupuesto.");
  if (inputs.length > MAX_BUDGET_LINES) throw new BudgetMathError("Demasiados ítems en un solo presupuesto.");
  const partial = inputs.map((raw) => {
    const description = (raw.description ?? "").trim().slice(0, 200);
    if (!description) throw new BudgetMathError("Cada ítem necesita una descripción.");
    const quantity = whole(raw.quantity);
    const unitPrice = whole(raw.unitPrice);
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) throw new BudgetMathError(`La cantidad de «${description}» no es válida.`);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > MAX_UNIT_PRICE) throw new BudgetMathError(`El precio de «${description}» no es válido.`);
    const gross = quantity * unitPrice;
    const own = discountAmountOf(gross, raw.discount);
    return { treatmentId: raw.treatmentId || null, stage: raw.stage?.trim().slice(0, 60) || null, description, quantity, unitPrice, gross, own };
  });
  const subtotal = partial.reduce((a, l) => a + l.gross, 0);
  const afterItems = partial.reduce((a, l) => a + (l.gross - l.own), 0);
  const general = discountAmountOf(afterItems, globalDiscount);
  const shares = spread(
    general,
    partial.map((l) => l.gross - l.own),
  );
  const lines: BudgetLine[] = partial.map((l, i) => {
    const discountAmount = l.own + shares[i];
    return {
      treatmentId: l.treatmentId,
      stage: l.stage,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      gross: l.gross,
      discountAmount,
      total: l.gross - discountAmount,
    };
  });
  const discountTotal = lines.reduce((a, l) => a + l.discountAmount, 0);
  const total = subtotal - discountTotal;
  return { lines, subtotal, discountTotal, total, discountPercent: subtotal > 0 ? (discountTotal / subtotal) * 100 : 0 };
}

/** ¿El descuento pasa el tope de la caja? (Sobre el tope, lo autoriza un Administrador, igual que en la caja.) */
export function exceedsDiscountLimit(discountPercent: number, limitPercent: number) {
  return discountPercent > limitPercent + 1e-9;
}

export type BudgetStatusValue = "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";

/** Estado efectivo: un presupuesto enviado y sin respuesta vence al pasar su vigencia (fin del día indicado). */
export function effectiveStatus(status: BudgetStatusValue, validUntil: Date, now: Date = new Date()): BudgetStatusValue {
  return status === "SENT" && validUntil.getTime() < now.getTime() ? "EXPIRED" : status;
}

/** Suma de los ítems aceptados (aceptación por etapas). */
export function acceptedTotalOf(items: Array<{ id: string; total: number }>, acceptedIds: readonly string[]) {
  const set = new Set(acceptedIds);
  return items.filter((i) => set.has(i.id)).reduce((a, i) => a + i.total, 0);
}

/** Lo que falta cobrar de un ítem aceptado, según lo ya cobrado en la caja. Nunca negativo. */
export function pendingOf(itemTotal: number, billed: number) {
  return Math.max(0, itemTotal - Math.max(0, billed));
}

export const BUDGET_STATUS_LABEL: Record<BudgetStatusValue, string> = {
  DRAFT: "Borrador",
  SENT: "Enviado",
  ACCEPTED: "Aceptado",
  REJECTED: "Rechazado",
  EXPIRED: "Vencido",
};

export const clp = (n: number) =>
  `$${Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

/**
 * GC03 · Remuneraciones: cálculo de la liquidación de un profesional en un mes. Sin base de datos.
 *
 * - Honorarios base: si el profesional tiene reglas de comisión, la suma de sus comisiones del mes (caja);
 *   si no, lo cobrado por sus atenciones menos la retención de la clínica (el modo de siempre).
 * - Bonos y descuentos: fijos o en porcentaje de la base. Cambian el monto de la boleta.
 * - Retención SII sobre la boleta (base + bonos − descuentos).
 * - Anticipos: ya se pagaron; se descuentan de lo que queda por pagar, no de la boleta.
 * Montos en pesos enteros.
 */

export const ADJUSTMENT_KINDS = ["BONUS", "DEDUCTION", "ADVANCE"] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export const ADJUSTMENT_KIND_LABEL: Record<AdjustmentKind, string> = { BONUS: "Bono", DEDUCTION: "Descuento", ADVANCE: "Anticipo" };
export const ADJUSTMENT_MODES = ["AMOUNT", "PERCENT"] as const;
export type AdjustmentMode = (typeof ADJUSTMENT_MODES)[number];

export type PayMode = "SPLIT" | "COMMISSION";

export type AdjustmentLike = {
  id?: string;
  kind: AdjustmentKind;
  mode: AdjustmentMode;
  /** Pesos, o porcentaje con 2 decimales ×100 (1250 = 12,5 %). */ value: number;
};

export type LiquidationInput = {
  /** Lo cobrado por sus atenciones del mes. */
  grossAmount: number;
  /** Comisiones del mes según sus reglas (caja); null = el profesional no tiene reglas. */
  commissionAmount: number | null;
  clinicPercentage: number;
  siiPercentage: number;
  adjustments: AdjustmentLike[];
};

export type Liquidation = {
  payMode: PayMode;
  grossAmount: number;
  clinicRetentionAmount: number;
  /** Honorarios base (comisiones o cobrado − clínica). */
  commissionAmount: number;
  bonusAmount: number;
  deductionAmount: number;
  /** Monto de la boleta de honorarios. */
  invoiceAmount: number;
  siiRetentionAmount: number;
  /** Líquido de la boleta. */
  liquidAmount: number;
  advanceAmount: number;
  /** Lo que falta pagar (líquido − anticipos). Puede quedar negativo si los anticipos superan el líquido. */
  payableAmount: number;
  lines: Array<{ id?: string; kind: AdjustmentKind; amount: number }>;
};

const round = (n: number) => Math.round(Number.isFinite(n) ? n : 0);

/** Monto de un ajuste: fijo, o porcentaje de la base. */
export function adjustmentAmount(a: AdjustmentLike, base: number) {
  return a.mode === "PERCENT" ? round((base * a.value) / 10_000) : round(a.value);
}

export function computeLiquidation(input: LiquidationInput): Liquidation {
  const gross = round(input.grossAmount);
  const payMode: PayMode = input.commissionAmount === null ? "SPLIT" : "COMMISSION";
  const clinicRetentionAmount =
    payMode === "SPLIT" ? round((gross * (input.clinicPercentage || 0)) / 100) : Math.max(0, gross - round(input.commissionAmount ?? 0));
  const base = payMode === "SPLIT" ? gross - clinicRetentionAmount : round(input.commissionAmount ?? 0);

  let bonusAmount = 0;
  let deductionAmount = 0;
  let advanceAmount = 0;
  const lines: Liquidation["lines"] = [];
  for (const a of input.adjustments) {
    const amount = adjustmentAmount(a, base);
    if (a.kind === "BONUS") bonusAmount += amount;
    else if (a.kind === "DEDUCTION") deductionAmount += amount;
    else advanceAmount += amount;
    lines.push({ id: a.id, kind: a.kind, amount });
  }
  // La boleta no puede ser negativa: un descuento mayor que la base la deja en cero.
  const invoiceAmount = Math.max(0, base + bonusAmount - deductionAmount);
  const siiRetentionAmount = round((invoiceAmount * (input.siiPercentage || 0)) / 100);
  const liquidAmount = invoiceAmount - siiRetentionAmount;
  return {
    payMode,
    grossAmount: gross,
    clinicRetentionAmount,
    commissionAmount: base,
    bonusAmount,
    deductionAmount,
    invoiceAmount,
    siiRetentionAmount,
    liquidAmount,
    advanceAmount,
    payableAmount: liquidAmount - advanceAmount,
    lines,
  };
}

/** Problema de un ajuste antes de guardarlo (null si está bien). */
export function adjustmentProblem(a: AdjustmentLike) {
  if (!ADJUSTMENT_KINDS.includes(a.kind) || !ADJUSTMENT_MODES.includes(a.mode)) return "Tipo de ajuste no válido.";
  if (!Number.isInteger(a.value) || a.value <= 0) return "El monto debe ser mayor que cero.";
  if (a.mode === "PERCENT" && a.value > 10_000) return "El porcentaje no puede pasar de 100 %.";
  if (a.mode === "PERCENT" && a.kind === "ADVANCE") return "Un anticipo es un monto fijo.";
  if (a.mode === "AMOUNT" && a.value > 1_000_000_000) return "El monto es demasiado grande.";
  return null;
}

// ---------------------------------------------------------------------------
// Reglas de comisión
// ---------------------------------------------------------------------------

export type CommissionRuleLike = { id: string; doctorId: string; treatmentId: string | null; agreementId: string | null; kind: string; value: number };

/**
 * Regla que aplica a una línea, de la más específica a la más general:
 * convenio + prestación → convenio (todas) → prestación → general. Las reglas de convenio solo valen con ese convenio.
 */
export function pickCommissionRule(rules: CommissionRuleLike[], line: { doctorId: string | null; treatmentId: string | null; agreementId: string | null }) {
  if (!line.doctorId) return null;
  const mine = rules.filter((r) => r.doctorId === line.doctorId);
  const find = (agreementId: string | null, treatmentId: string | null) =>
    mine.find((r) => r.agreementId === agreementId && r.treatmentId === treatmentId) ?? null;
  return (
    (line.agreementId && line.treatmentId ? find(line.agreementId, line.treatmentId) : null) ??
    (line.agreementId ? find(line.agreementId, null) : null) ??
    (line.treatmentId ? find(null, line.treatmentId) : null) ??
    find(null, null)
  );
}

/** Comisión de una línea con su regla: porcentaje del total de la línea o monto fijo por unidad (con tope en el total). */
export function commissionFor(rule: Pick<CommissionRuleLike, "kind" | "value"> | null, total: number, quantity: number) {
  if (!rule) return 0;
  return rule.kind === "PERCENT" ? Math.round((total * rule.value) / 100) : Math.min(total, rule.value * quantity);
}

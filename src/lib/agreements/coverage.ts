/**
 * GC05 · Convenios: qué tarifa aplica y cuánto paga la entidad (isapre, empresa o seguro) y cuánto el paciente.
 * Sin base de datos: lo usan la caja (vista previa) y el servidor (cálculo que vale). Montos en pesos enteros.
 *
 * Reglas:
 * - La tarifa específica de la prestación gana a la general del convenio (sin prestación); entre dos que valen ese
 *   día gana la que empezó después (no deberían cruzarse: el servidor lo impide al guardar).
 * - Precio: el del convenio si lo tiene; si no, el de lista.
 * - Cobertura: copago fijo por unidad (el paciente paga eso y la entidad el resto), porcentaje o monto por unidad.
 * - Los descuentos de la sede bajan la parte del paciente; si la dejan en cero, bajan la de la entidad.
 * - Prestación sin tarifa: precio de lista, todo lo paga el paciente y se avisa.
 */

export const AGREEMENT_KINDS = ["ISAPRE", "EMPRESA", "SEGURO", "OTRO"] as const;
export type AgreementKind = (typeof AGREEMENT_KINDS)[number];
export const AGREEMENT_KIND_LABEL: Record<AgreementKind, string> = { ISAPRE: "Isapre", EMPRESA: "Empresa", SEGURO: "Seguro", OTRO: "Otro" };

export const RECEIVABLE_STATUSES = ["PENDING", "INVOICED", "PAID", "VOIDED"] as const;
export type ReceivableStatus = (typeof RECEIVABLE_STATUSES)[number];
export const RECEIVABLE_STATUS_LABEL: Record<ReceivableStatus, string> = { PENDING: "Por facturar", INVOICED: "Facturada", PAID: "Pagada", VOIDED: "Anulada" };

export type CoverageKind = "PERCENT" | "AMOUNT";

export type TariffLike = {
  id: string;
  treatmentId: string | null;
  /** Precio por unidad en el convenio; null = precio de lista. */
  price: number | null;
  coverageKind: CoverageKind;
  coverageValue: number;
  /** Copago fijo del paciente por unidad; si está, manda sobre la cobertura. */
  copay: number | null;
  validFrom: string;
  validTo: string | null;
  active?: boolean;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** ¿La tarifa vale ese día (AAAA-MM-DD)? */
export function tariffValidOn(t: Pick<TariffLike, "validFrom" | "validTo" | "active">, date: string) {
  if (t.active === false) return false;
  return t.validFrom <= date && (t.validTo === null || t.validTo >= date);
}

/** Tarifa que se aplica a una prestación ese día. */
export function pickTariff<T extends TariffLike>(tariffs: T[], treatmentId: string | null | undefined, date: string): T | null {
  const valid = tariffs.filter((t) => tariffValidOn(t, date));
  const latest = (list: T[]) => list.sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0] ?? null;
  if (treatmentId) {
    const specific = latest(valid.filter((t) => t.treatmentId === treatmentId));
    if (specific) return specific;
  }
  return latest(valid.filter((t) => t.treatmentId === null));
}

/** ¿Se cruzan dos vigencias? (null = sin fin) */
export function rangesOverlap(a: { validFrom: string; validTo: string | null }, b: { validFrom: string; validTo: string | null }) {
  const aEnd = a.validTo ?? "9999-12-31";
  const bEnd = b.validTo ?? "9999-12-31";
  return a.validFrom <= bEnd && b.validFrom <= aEnd;
}

/** Otra tarifa activa de la misma prestación cuya vigencia se cruza con la nueva (o null). */
export function findOverlap<T extends TariffLike>(existing: T[], candidate: Omit<TariffLike, "id"> & { id?: string | null }): T | null {
  return existing.find((t) => t.active !== false && t.id !== candidate.id && t.treatmentId === candidate.treatmentId && rangesOverlap(t, candidate)) ?? null;
}

/** Revisa una tarifa antes de guardarla. Devuelve el problema en palabras o null. */
export function tariffProblem(t: Omit<TariffLike, "id">): string | null {
  if (!DAY.test(t.validFrom)) return "Indica desde qué fecha vale la tarifa.";
  if (t.validTo !== null && !DAY.test(t.validTo)) return "La fecha de término no es válida.";
  if (t.validTo !== null && t.validTo < t.validFrom) return "La vigencia termina antes de empezar.";
  if (t.price !== null && (!Number.isInteger(t.price) || t.price < 0)) return "El precio del convenio no es válido.";
  if (t.copay !== null && (!Number.isInteger(t.copay) || t.copay < 0)) return "El copago no es válido.";
  if (!Number.isInteger(t.coverageValue) || t.coverageValue < 0) return "La cobertura no es válida.";
  if (t.coverageKind === "PERCENT" && t.coverageValue > 100) return "La cobertura no puede superar el 100 %.";
  if (t.copay === null && t.coverageValue === 0) return "Indica la cobertura o el copago.";
  return null;
}

export type CoverageLineInput = {
  treatmentId?: string | null;
  /** Precio de lista por unidad (o el que se escribió a mano si no hay prestación). */
  listPrice: number;
  quantity: number;
  /** Descuento de la sede sobre esta línea, en pesos. */
  discountAmount?: number;
};

export type CoverageLine = {
  tariffId: string | null;
  unitPrice: number;
  gross: number;
  discountAmount: number;
  total: number;
  /** Lo que paga la entidad. */
  agreement: number;
  /** Lo que paga el paciente. */
  patient: number;
  warning: string | null;
};

/** Precio y cobertura de una línea. Sin tarifa, todo lo paga el paciente. */
export function lineCoverage(line: CoverageLineInput, tariff: TariffLike | null): CoverageLine {
  const quantity = Math.max(1, Math.round(line.quantity));
  const unitPrice = Math.max(0, Math.round(tariff?.price ?? line.listPrice));
  const gross = unitPrice * quantity;
  const discountAmount = Math.min(gross, Math.max(0, Math.round(line.discountAmount ?? 0)));
  const total = gross - discountAmount;
  let covered = 0;
  if (tariff) {
    if (tariff.copay !== null) covered = Math.max(0, gross - tariff.copay * quantity);
    else if (tariff.coverageKind === "PERCENT") covered = Math.round((gross * tariff.coverageValue) / 100);
    else covered = Math.min(gross, tariff.coverageValue * quantity);
  }
  const agreement = Math.min(covered, total);
  return {
    tariffId: tariff?.id ?? null,
    unitPrice,
    gross,
    discountAmount,
    total,
    agreement,
    patient: total - agreement,
    warning: tariff || !line.treatmentId ? null : "Sin tarifa en el convenio: se cobra a precio de lista y lo paga el paciente.",
  };
}

export type SaleCoverage = { lines: CoverageLine[]; total: number; agreement: number; patient: number; warnings: string[] };

/**
 * Cobertura de un cobro completo. `globalDiscount` es el descuento sobre el total (después de los de cada línea):
 * baja primero la parte del paciente y, si no alcanza, la de la entidad (desde la última línea).
 */
export function saleCoverage(lines: CoverageLineInput[], tariffs: TariffLike[], date: string, globalDiscount = 0): SaleCoverage {
  const out = lines.map((l) => lineCoverage(l, l.treatmentId ? pickTariff(tariffs, l.treatmentId, date) : null));
  const afterItems = out.reduce((a, l) => a + l.total, 0);
  const discount = Math.min(afterItems, Math.max(0, Math.round(globalDiscount)));
  const total = afterItems - discount;
  let agreement = out.reduce((a, l) => a + l.agreement, 0);
  let excess = agreement - total;
  for (let i = out.length - 1; i >= 0 && excess > 0; i--) {
    const cut = Math.min(out[i].agreement, excess);
    out[i] = { ...out[i], agreement: out[i].agreement - cut, patient: out[i].patient + cut };
    excess -= cut;
    agreement -= cut;
  }
  const warnings = Array.from(new Set(out.map((l) => l.warning).filter((w): w is string => Boolean(w))));
  return { lines: out, total, agreement, patient: total - agreement, warnings };
}

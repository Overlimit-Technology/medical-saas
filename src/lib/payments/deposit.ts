/** 3.2 · Abono al reservar: reglas puras (sin base de datos). */

export type DepositMode = "FIXED" | "PERCENT";
export const DEPOSIT_MODES: DepositMode[] = ["FIXED", "PERCENT"];
export const DEFAULT_HOLD_MINUTES = 30;
/** Mercado Pago no acepta cobros muy chicos: bajo este monto no se pide abono. */
export const MIN_DEPOSIT_CLP = 100;

export function isDepositMode(value: unknown): value is DepositMode {
  return value === "FIXED" || value === "PERCENT";
}

/** Valida lo que se guarda en el tratamiento. Devuelve un mensaje de error o el par normalizado. */
export function normalizeDeposit(mode: unknown, value: unknown): { ok: true; mode: DepositMode | null; value: number | null } | { ok: false; error: string } {
  if (mode === null || mode === undefined || mode === "") return { ok: true, mode: null, value: null };
  if (!isDepositMode(mode)) return { ok: false, error: "Tipo de abono no válido." };
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "Escribe el monto o porcentaje del abono." };
  if (mode === "PERCENT" && n > 100) return { ok: false, error: "El porcentaje va de 1 a 100." };
  if (mode === "FIXED" && n > 10_000_000) return { ok: false, error: "El abono es demasiado alto." };
  return { ok: true, mode, value: n };
}

/** Monto del abono en CLP (0 = sin abono). Un monto fijo nunca supera el precio, si el tratamiento tiene precio. */
export function depositAmount(price: number, mode: string | null | undefined, value: number | null | undefined): number {
  if (!isDepositMode(mode) || !value || value <= 0) return 0;
  const p = Math.max(0, Math.round(price));
  const raw = mode === "PERCENT" ? Math.round((p * Math.min(value, 100)) / 100) : p > 0 ? Math.min(Math.round(value), p) : Math.round(value);
  return raw >= MIN_DEPOSIT_CLP ? raw : 0;
}

/** Minutos para pagar (10 a 1440; por defecto 30). */
export function holdMinutes(value: number | null | undefined): number {
  if (!value || !Number.isFinite(value)) return DEFAULT_HOLD_MINUTES;
  return Math.min(1440, Math.max(10, Math.round(value)));
}

/** Qué hacer con un abono pendiente cuyo plazo venció. */
export function expiryDecision(
  payment: { status: string; expiresAt: Date | null },
  appointment: { status: string } | null,
  now: Date
): "SKIP" | "EXPIRE" | "EXPIRE_AND_RELEASE" {
  if (payment.status !== "PENDING" || !payment.expiresAt || payment.expiresAt.getTime() > now.getTime()) return "SKIP";
  // Solo se libera una hora que sigue pendiente: si recepción ya la confirmó, la decisión es de la clínica.
  if (appointment && appointment.status === "SCHEDULED") return "EXPIRE_AND_RELEASE";
  return "EXPIRE";
}

export function depositLabel(mode: string | null | undefined, value: number | null | undefined, formatClp: (n: number) => string): string | null {
  if (!isDepositMode(mode) || !value) return null;
  return mode === "PERCENT" ? `Abono ${value} %` : `Abono ${formatClp(value)}`;
}

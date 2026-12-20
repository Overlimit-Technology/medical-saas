/**
 * 3.1 · Reglas puras de la capa de pagos (sin base ni red): estados, montos devolvibles y textos.
 */
export const PAYMENT_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED", "REFUNDED", "PARTIALLY_REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PROVIDERS = ["mercadopago", "klap", "simulado"] as const;
export type ProviderKey = (typeof PROVIDERS)[number];

export const PROVIDER_LABEL: Record<ProviderKey, string> = { mercadopago: "Mercado Pago", klap: "Klap", simulado: "Modo de prueba" };
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: "Pendiente",
  APPROVED: "Pagado",
  REJECTED: "Rechazado",
  CANCELLED: "Cancelado",
  EXPIRED: "Vencido",
  REFUNDED: "Devuelto",
  PARTIALLY_REFUNDED: "Devuelto en parte",
};

/** Mercado Pago (payments): approved, pending, in_process, authorized, rejected, cancelled, refunded, charged_back. */
export function fromMercadoPagoStatus(status: string | null | undefined): PaymentStatus {
  switch (status) {
    case "approved":
      return "APPROVED";
    case "rejected":
      return "REJECTED";
    case "cancelled":
      return "CANCELLED";
    case "refunded":
    case "charged_back":
      return "REFUNDED";
    default:
      return "PENDING";
  }
}

/** Un estado final no vuelve atrás (salvo que una devolución lo cambie). */
export function canMoveTo(from: PaymentStatus, to: PaymentStatus): boolean {
  if (from === to) return false;
  if (from === "PENDING") return true;
  if (from === "EXPIRED" || from === "CANCELLED" || from === "REJECTED") return to === "APPROVED"; // pago tardío
  if (from === "APPROVED") return to === "REFUNDED" || to === "PARTIALLY_REFUNDED";
  if (from === "PARTIALLY_REFUNDED") return to === "REFUNDED";
  return false;
}

export const refundable = (p: { amount: number; refundedAmount: number; status: string }) =>
  p.status === "APPROVED" || p.status === "PARTIALLY_REFUNDED" ? Math.max(0, p.amount - p.refundedAmount) : 0;

/** Valida el monto de una devolución: null = total. */
export function refundAmount(p: { amount: number; refundedAmount: number; status: string }, requested: number | null | undefined): { ok: true; amount: number } | { ok: false; error: string } {
  const max = refundable(p);
  if (max <= 0) return { ok: false, error: "Este pago no tiene saldo para devolver." };
  if (requested === null || requested === undefined) return { ok: true, amount: max };
  const amount = Math.round(Number(requested));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "El monto a devolver no es válido." };
  if (amount > max) return { ok: false, error: `Solo se pueden devolver hasta $${max.toLocaleString("es-CL")}.` };
  return { ok: true, amount };
}

export const statusAfterRefund = (amount: number, refunded: number): PaymentStatus => (refunded >= amount ? "REFUNDED" : "PARTIALLY_REFUNDED");

/** Clave del evento: el mismo cambio de estado de un pago no se procesa dos veces. */
/** 3.3 · Ventana para considerar dos pagos como duplicados. */
export const DUPLICATE_WINDOW_MS = 10 * 60_000;

type DupCandidate = { id: string; clinicId: string; patientId: string | null; amount: number; saleId: string | null; appointmentId: string | null; status: string; approvedAt: Date | null };

/** 3.3 · Mismo paciente, mismo monto, misma deuda (cuenta o cita) y aprobados con menos de 10 minutos de diferencia. */
export function isDuplicatePayment(a: DupCandidate, b: DupCandidate): boolean {
  if (a.id === b.id || a.clinicId !== b.clinicId) return false;
  if (!a.patientId || a.patientId !== b.patientId || a.amount !== b.amount) return false;
  const sameDebt = (a.saleId && a.saleId === b.saleId) || (a.appointmentId && a.appointmentId === b.appointmentId);
  if (!sameDebt) return false;
  const ok = (s: string) => s === "APPROVED" || s === "PARTIALLY_REFUNDED";
  if (!ok(a.status) || !ok(b.status) || !a.approvedAt || !b.approvedAt) return false;
  return Math.abs(a.approvedAt.getTime() - b.approvedAt.getTime()) < DUPLICATE_WINDOW_MS;
}

/** 3.3 · Clave de una devolución: el mismo pedido (pago, monto ya devuelto y monto pedido) no se envía dos veces. */
export const refundKey = (paymentId: string, alreadyRefunded: number, amount: number) => `rf_${paymentId}_${alreadyRefunded}_${amount}`;

/** 3.2 · Clave de un cobro de deuda: misma cuenta, mismo saldo y misma ventana de 10 minutos = mismo cobro. */
export function debtPaymentKey(saleId: string, balance: number, now: Date): string {
  return `debt_${saleId}_${Math.round(balance)}_${Math.floor(now.getTime() / 600_000)}`;
}

export const paymentEventKey = (provider: string, externalPaymentId: string, status: string) => `${provider}:${externalPaymentId}:${status}`;

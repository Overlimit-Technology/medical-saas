import type { PaymentStatus, ProviderKey } from "@/lib/payments/rules";
import type { PosProvider } from "@/server/pos/provider";

/**
 * 3.1 · Interfaz común de proveedores de pago. Cada banco o adquirente se suma con un adaptador.
 * El dinero va directo a la cuenta de la clínica: Zensya solo usa el token que la clínica autorizó.
 */
export type OnlineChargeInput = {
  /** Nuestro Payment.id: el proveedor lo devuelve como referencia externa. */
  reference: string;
  amount: number;
  title: string;
  payerEmail?: string | null;
  notificationUrl: string;
  /** A dónde vuelve el paciente al terminar (éxito, pendiente o falla). */
  returnUrl: string;
  expiresAt?: Date | null;
  idempotencyKey: string;
};

export type OnlineCharge = { externalId: string; checkoutUrl: string };

export type RemotePayment = {
  externalPaymentId: string;
  reference: string | null;
  status: PaymentStatus;
  amount: number;
  methodDetail?: string | null;
  last4?: string | null;
  authCode?: string | null;
  approvedAt?: Date | null;
  refundedAmount?: number;
};

export type RefundResult = { externalRefundId: string; amount: number; status: "APPROVED" | "PENDING" | "REJECTED" };

export type TerminalInfo = { id: string; label: string; status: "ONLINE" | "OFFLINE" | "UNKNOWN" };

/** Cobro en terminal: la interfaz POS existente más cancelar y listar terminales. */
export interface TerminalProvider extends PosProvider {
  cancel(providerId: string): Promise<{ ok: boolean; message?: string }>;
  listTerminals(): Promise<TerminalInfo[]>;
}

export interface PaymentProvider {
  key: ProviderKey;
  /** Enlace o checkout para pagar en línea. */
  createOnlineCharge(input: OnlineChargeInput): Promise<OnlineCharge>;
  /** Estado de un pago en el proveedor (null = no existe). */
  getPayment(externalPaymentId: string): Promise<RemotePayment | null>;
  /** Pagos asociados a nuestra referencia (para conciliar si un webhook no llegó). */
  findByReference(reference: string): Promise<RemotePayment[]>;
  /** Devolución total (amount null) o parcial. */
  refund(externalPaymentId: string, amount: number | null, idempotencyKey: string): Promise<RefundResult>;
  /** Cobro en máquina, si el proveedor lo ofrece. */
  terminals(): TerminalProvider | null;
}

export class PaymentProviderError extends Error {
  constructor(message: string, public code: "NOT_READY" | "AUTH" | "REMOTE" | "INVALID" = "REMOTE", public status = 502) {
    super(message);
    this.name = "PaymentProviderError";
  }
}

export type PaymentMethodKey = "CASH" | "DEBIT" | "CREDIT" | "TRANSFER" | "OTHER";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethodKey | "UNKNOWN", string> = {
  CASH: "Efectivo",
  DEBIT: "Débito",
  CREDIT: "Crédito",
  TRANSFER: "Transferencia",
  OTHER: "Otro",
  UNKNOWN: "Sin medio registrado",
};

export const PAYMENT_METHODS: PaymentMethodKey[] = ["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"];

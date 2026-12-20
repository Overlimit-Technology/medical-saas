import { simulatedProvider as simulatedPos, type PosResult } from "@/server/pos/provider";
import type { OnlineCharge, PaymentProvider, RefundResult, RemotePayment, TerminalProvider } from "../types";

/**
 * 3.1 · Proveedor simulado para desarrollo y tests. Nunca mueve dinero.
 * En línea: el enlace lleva a /pago-simulado/<referencia>, donde se elige «Aprobar» o «Rechazar».
 * Montos terminados en 1 se rechazan al aprobar (igual que el simulador POS).
 */
type SimPayment = RemotePayment & { refunds: number };
const g = globalThis as unknown as { zsPaySim?: Map<string, SimPayment> };
const payments = (g.zsPaySim ??= new Map<string, SimPayment>());

export function simulateOnlineResult(input: { reference: string; amount: number; approve: boolean }): RemotePayment {
  const externalPaymentId = `sim_pay_${input.reference}`;
  const approved = input.approve && input.amount % 10 !== 1;
  const p: SimPayment = {
    externalPaymentId,
    reference: input.reference,
    status: approved ? "APPROVED" : "REJECTED",
    amount: input.amount,
    methodDetail: "simulado",
    last4: approved ? "4242" : null,
    authCode: approved ? `SIM${String(input.amount).slice(-6)}` : null,
    approvedAt: approved ? new Date() : null,
    refundedAmount: 0,
    refunds: 0,
  };
  payments.set(externalPaymentId, p);
  return p;
}

export function simulatedPaymentProvider(input: { origin: string; deliverPos?: (r: PosResult) => Promise<unknown> }): PaymentProvider {
  const pos = simulatedPos(input.deliverPos ?? (async () => undefined));
  const terminals: TerminalProvider = {
    ...pos,
    async cancel() {
      return { ok: true };
    },
    async listTerminals() {
      return [
        { id: "SIM-001", label: "Máquina de prueba 1", status: "ONLINE" },
        { id: "SIM-OFF", label: "Máquina de prueba apagada", status: "OFFLINE" },
      ];
    },
  };
  return {
    key: "simulado",
    async createOnlineCharge(charge): Promise<OnlineCharge> {
      return { externalId: `sim_pref_${charge.reference}`, checkoutUrl: `${input.origin.replace(/\/+$/, "")}/pago-simulado/${encodeURIComponent(charge.reference)}` };
    },
    async getPayment(id) {
      return payments.get(id) ?? null;
    },
    async findByReference(reference) {
      return Array.from(payments.values()).filter((p) => p.reference === reference);
    },
    async refund(id, amount): Promise<RefundResult> {
      const p = payments.get(id);
      if (!p || p.status !== "APPROVED") return { externalRefundId: "", amount: 0, status: "REJECTED" };
      const value = amount ?? p.amount - (p.refundedAmount ?? 0);
      p.refundedAmount = (p.refundedAmount ?? 0) + value;
      p.refunds += 1;
      return { externalRefundId: `sim_ref_${id}_${p.refunds}`, amount: value, status: "APPROVED" };
    },
    terminals: () => terminals,
  };
}

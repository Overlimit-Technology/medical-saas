import { createHmac } from "crypto";

/**
 * 3.5 · Flow (flow.cl) para el cargo mensual automático a tarjeta de la suscripción de cada clínica.
 * Aquí el que cobra es Zensya (la clínica le paga a Zensya), con la cuenta Flow de Zensya.
 *
 * API: cada llamada lleva apiKey y la firma «s» = HMAC-SHA256 (hex) de los parámetros ordenados por nombre y
 * concatenados como nombre+valor, con FLOW_SECRET_KEY. Producción https://www.flow.cl/api; pruebas
 * https://sandbox.flow.cl/api (FLOW_BASE_URL). Sin claves (o con FLOW_MODE=simulado) se usa el modo simulado.
 */

export type FlowCustomer = { customerId: string };
export type FlowRegisterStart = { url: string; token: string };
export type FlowCard = { status: "ACTIVE" | "PENDING" | "FAILED"; brand: string | null; last4: string | null; customerId: string | null };
export type FlowChargeResult = { status: "PAID" | "PENDING" | "REJECTED"; flowOrder: string | null; message: string | null };

export interface FlowClient {
  mode: "real" | "simulado";
  createCustomer(input: { name: string; email: string; externalId: string }): Promise<FlowCustomer>;
  startCardRegister(input: { customerId: string; returnUrl: string }): Promise<FlowRegisterStart>;
  cardStatus(token: string): Promise<FlowCard>;
  charge(input: { customerId: string; amount: number; subject: string; commerceOrder: string; currency?: "CLP" | "UF" }): Promise<FlowChargeResult>;
  chargeStatus(flowOrder: string): Promise<FlowChargeResult>;
}

export class FlowError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
    this.name = "FlowError";
  }
}

/** Firma de Flow: parámetros ordenados por nombre, «nombrevalor» seguidos, HMAC-SHA256 en hex. */
export function flowSign(params: Record<string, string | number>, secret: string): string {
  const text = Object.keys(params)
    .filter((k) => k !== "s")
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join("");
  return createHmac("sha256", secret).update(text).digest("hex");
}

/** Flow informa el estado de un cobro con números: 1 pendiente, 2 pagado, 3 rechazado, 4 anulado. */
export function fromFlowStatus(status: unknown): FlowChargeResult["status"] {
  const n = Number(status);
  if (n === 2) return "PAID";
  if (n === 1) return "PENDING";
  return "REJECTED";
}

export function flowConfig() {
  const apiKey = process.env.FLOW_API_KEY?.trim();
  const secret = process.env.FLOW_SECRET_KEY?.trim();
  const baseUrl = (process.env.FLOW_BASE_URL?.trim() || "https://www.flow.cl/api").replace(/\/+$/, "");
  const forced = process.env.FLOW_MODE?.trim().toLowerCase() === "simulado";
  return { apiKey, secret, baseUrl, simulated: forced || !apiKey || !secret };
}

export function realFlowClient(cfg: { apiKey: string; secret: string; baseUrl: string }): FlowClient {
  const call = async <T>(method: "GET" | "POST", path: string, params: Record<string, string | number>): Promise<T> => {
    const all: Record<string, string | number> = { apiKey: cfg.apiKey, ...params };
    all.s = flowSign(all, cfg.secret);
    const body = new URLSearchParams(Object.entries(all).map(([k, v]) => [k, String(v)]));
    const res = await fetch(method === "GET" ? `${cfg.baseUrl}${path}?${body.toString()}` : `${cfg.baseUrl}${path}`, {
      method,
      headers: method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : undefined,
      body: method === "POST" ? body.toString() : undefined,
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as T & { code?: number; message?: string };
    if (!res.ok) throw new FlowError(json.message ? `Flow: ${json.message}` : `Flow respondió ${res.status}.`, res.status === 401 ? 502 : 502);
    return json;
  };
  return {
    mode: "real",
    async createCustomer(input) {
      const r = await call<{ customerId: string }>("POST", "/customer/create", { name: input.name.slice(0, 80), email: input.email, externalId: input.externalId });
      return { customerId: String(r.customerId) };
    },
    async startCardRegister(input) {
      const r = await call<{ url: string; token: string }>("POST", "/customer/register", { customerId: input.customerId, url_return: input.returnUrl });
      return { url: `${r.url}?token=${encodeURIComponent(r.token)}`, token: r.token };
    },
    async cardStatus(token) {
      const r = await call<{ status: string | number; customerId?: string; creditCardType?: string; last4CardDigits?: string }>("GET", "/customer/getRegisterStatus", { token });
      return { status: String(r.status) === "1" ? "ACTIVE" : String(r.status) === "0" ? "PENDING" : "FAILED", brand: r.creditCardType ?? null, last4: r.last4CardDigits ?? null, customerId: r.customerId ? String(r.customerId) : null };
    },
    async charge(input) {
      const params: Record<string, string | number> = { customerId: input.customerId, amount: Math.round(input.amount), subject: input.subject.slice(0, 100), commerceOrder: input.commerceOrder };
      if (input.currency && input.currency !== "CLP") params.currency = input.currency;
      const r = await call<{ status: number; flowOrder?: number | string; paymentResult?: { status?: number } }>("POST", "/customer/charge", params);
      return { status: fromFlowStatus(r.status ?? r.paymentResult?.status), flowOrder: r.flowOrder !== undefined ? String(r.flowOrder) : null, message: null };
    },
    async chargeStatus(flowOrder) {
      const r = await call<{ status: number; flowOrder: number | string }>("GET", "/payment/getStatusByFlowOrder", { flowOrder });
      return { status: fromFlowStatus(r.status), flowOrder: String(r.flowOrder ?? flowOrder), message: null };
    },
  };
}

/**
 * Modo simulado (desarrollo y tests): la tarjeta queda registrada al instante y un monto terminado en 1 se rechaza,
 * igual que en los otros simuladores de pago.
 */
export function simulatedFlowClient(): FlowClient {
  return {
    mode: "simulado",
    async createCustomer(input) {
      return { customerId: `sim_cus_${input.externalId}` };
    },
    async startCardRegister(input) {
      const token = `sim_tok_${input.customerId}`;
      return { url: `${input.returnUrl}${input.returnUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`, token };
    },
    async cardStatus(token) {
      return { status: token.startsWith("sim_tok_") ? "ACTIVE" : "FAILED", brand: "Visa (prueba)", last4: "4242", customerId: token.replace(/^sim_tok_/, "") };
    },
    async charge(input) {
      const ok = Math.round(input.amount) % 10 !== 1;
      return { status: ok ? "PAID" : "REJECTED", flowOrder: `sim_${input.commerceOrder}`, message: ok ? null : "Tarjeta rechazada (simulado)." };
    },
    async chargeStatus(flowOrder) {
      return { status: "PAID", flowOrder, message: null };
    },
  };
}

export function flowClient(): FlowClient {
  const cfg = flowConfig();
  if (cfg.simulated) {
    if (process.env.NODE_ENV === "production" && process.env.FLOW_MODE?.trim().toLowerCase() !== "simulado") {
      throw new FlowError("El cobro automático con tarjeta aún no está configurado (FLOW_API_KEY y FLOW_SECRET_KEY).", 503);
    }
    return simulatedFlowClient();
  }
  return realFlowClient({ apiKey: cfg.apiKey!, secret: cfg.secret!, baseUrl: cfg.baseUrl });
}

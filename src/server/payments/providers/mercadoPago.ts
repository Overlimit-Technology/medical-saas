import { createHmac, timingSafeEqual } from "crypto";
import { fromMercadoPagoStatus } from "@/lib/payments/rules";
import type { PosResult } from "@/server/pos/provider";
import { PaymentProviderError, type OnlineCharge, type OnlineChargeInput, type PaymentProvider, type RefundResult, type RemotePayment, type TerminalInfo, type TerminalProvider } from "../types";

/**
 * 3.1 · Adaptador de Mercado Pago.
 * - La clínica conecta su cuenta con OAuth: el token es de la clínica y el dinero llega a su cuenta.
 * - En línea: Checkout Pro (preferencias) + webhooks de `payment`.
 * - Presencial: máquinas Point con la API de órdenes (`/v1/orders`, type point).
 * - Devoluciones: `/v1/payments/{id}/refunds`.
 * MP_API_BASE_URL y MP_AUTH_BASE_URL permiten apuntar a un servidor falso en desarrollo y tests.
 */
const apiBase = () => (process.env.MP_API_BASE_URL?.trim() || "https://api.mercadopago.com").replace(/\/+$/, "");
const authBase = () => (process.env.MP_AUTH_BASE_URL?.trim() || "https://auth.mercadopago.cl").replace(/\/+$/, "");

type Json = Record<string, unknown>;

async function mpRequest<T>(path: string, init: { token?: string; method?: string; body?: unknown; idempotencyKey?: string; form?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["X-Idempotency-Key"] = init.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined, cache: "no-store" });
  } catch {
    throw new PaymentProviderError("No pudimos comunicarnos con Mercado Pago. Intenta de nuevo en unos minutos.");
  }
  const text = await res.text();
  let data: Json = {};
  try {
    data = text ? (JSON.parse(text) as Json) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const message = typeof data.message === "string" ? data.message : `Mercado Pago respondió ${res.status}.`;
    if (res.status === 401 || res.status === 403) throw new PaymentProviderError(`Mercado Pago rechazó el acceso: ${message}. Vuelve a conectar la cuenta.`, "AUTH", 502);
    if (res.status === 404) throw new PaymentProviderError("Mercado Pago no encontró ese registro.", "REMOTE", 404);
    throw new PaymentProviderError(`Mercado Pago: ${message}`);
  }
  return data as T;
}

// ─── OAuth (lo hace Zensya como aplicación; la cuenta es de la clínica) ─────

export function mercadoPagoAuthorizeUrl(input: { clientId: string; redirectUri: string; state: string }) {
  const url = new URL(`${authBase()}/authorization`);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("platform_id", "mp");
  url.searchParams.set("state", input.state);
  url.searchParams.set("redirect_uri", input.redirectUri);
  return url.toString();
}

export type MercadoPagoTokens = { accessToken: string; refreshToken: string | null; publicKey: string | null; userId: string; expiresAt: Date | null; liveMode: boolean };

const toTokens = (d: Json): MercadoPagoTokens => {
  if (typeof d.access_token !== "string" || !d.access_token) throw new PaymentProviderError("Mercado Pago no entregó el acceso.", "AUTH");
  const expires = Number(d.expires_in);
  return {
    accessToken: d.access_token,
    refreshToken: typeof d.refresh_token === "string" ? d.refresh_token : null,
    publicKey: typeof d.public_key === "string" ? d.public_key : null,
    userId: String(d.user_id ?? ""),
    expiresAt: Number.isFinite(expires) && expires > 0 ? new Date(Date.now() + expires * 1000) : null,
    liveMode: d.live_mode !== false,
  };
};

export async function mercadoPagoExchangeCode(input: { clientId: string; clientSecret: string; code: string; redirectUri: string }) {
  return toTokens(
    await mpRequest<Json>("/oauth/token", {
      body: { client_id: input.clientId, client_secret: input.clientSecret, grant_type: "authorization_code", code: input.code, redirect_uri: input.redirectUri },
    })
  );
}

export async function mercadoPagoRefresh(input: { clientId: string; clientSecret: string; refreshToken: string }) {
  return toTokens(await mpRequest<Json>("/oauth/token", { body: { client_id: input.clientId, client_secret: input.clientSecret, grant_type: "refresh_token", refresh_token: input.refreshToken } }));
}

export async function mercadoPagoAccount(token: string) {
  const me = await mpRequest<Json>("/users/me", { token });
  const email = typeof me.email === "string" ? me.email : null;
  const nick = typeof me.nickname === "string" ? me.nickname : null;
  return { id: String(me.id ?? ""), label: nick ?? email ?? `Cuenta ${String(me.id ?? "")}` };
}

/**
 * Firma del webhook: cabecera x-signature «ts=…,v1=…», HMAC-SHA256 con la clave secreta de la aplicación sobre
 * «id:<data.id>;request-id:<x-request-id>;ts:<ts>;». data.id va en minúsculas si es alfanumérico.
 */
export function validMercadoPagoSignature(input: { signature: string | null; requestId: string | null; dataId: string | null; secret: string | undefined | null; now?: number; toleranceSeconds?: number }) {
  if (!input.secret || !input.signature) return false;
  const parts = Object.fromEntries(
    input.signature.split(",").map((p) => {
      const [k, ...v] = p.trim().split("=");
      return [k, v.join("=")];
    })
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;
  if (input.toleranceSeconds) {
    const seconds = Number(ts) > 1e12 ? Number(ts) / 1000 : Number(ts);
    if (!Number.isFinite(seconds) || Math.abs((input.now ?? Date.now()) / 1000 - seconds) > input.toleranceSeconds) return false;
  }
  let manifest = "";
  if (input.dataId) manifest += `id:${/^[a-z0-9]+$/i.test(input.dataId) ? input.dataId.toLowerCase() : input.dataId};`;
  if (input.requestId) manifest += `request-id:${input.requestId};`;
  manifest += `ts:${ts};`;
  const expected = createHmac("sha256", input.secret).update(manifest).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

// ─── Adaptador ───────────────────────────────────────────────────────────

type MpPayment = {
  id?: number | string;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  transaction_amount_refunded?: number;
  external_reference?: string | null;
  date_approved?: string | null;
  payment_method_id?: string;
  payment_type_id?: string;
  card?: { last_four_digits?: string | null };
  authorization_code?: string | null;
};

const toRemote = (p: MpPayment): RemotePayment => ({
  externalPaymentId: String(p.id ?? ""),
  reference: p.external_reference ?? null,
  status: fromMercadoPagoStatus(p.status),
  amount: Math.round(Number(p.transaction_amount ?? 0)),
  methodDetail: [p.payment_type_id, p.payment_method_id].filter(Boolean).join(" · ") || null,
  last4: p.card?.last_four_digits ?? null,
  authCode: p.authorization_code ?? null,
  approvedAt: p.date_approved ? new Date(p.date_approved) : null,
  refundedAmount: Math.round(Number(p.transaction_amount_refunded ?? 0)),
});

type MpOrder = { id?: string; status?: string; status_detail?: string; transactions?: { payments?: Array<{ id?: string; status?: string; amount?: string; payment_method?: { type?: string; id?: string } }> } };

function orderResult(order: MpOrder): PosResult | null {
  const id = String(order.id ?? "");
  const base = { providerId: id, eventId: `mp_order_${id}_${order.status ?? ""}` };
  const pay = order.transactions?.payments?.[0];
  switch (order.status) {
    case "processed":
      return { ...base, status: "APPROVED", cardType: pay?.payment_method?.type === "credit_card" ? "CREDIT" : "DEBIT", authCode: pay?.id ?? undefined };
    case "canceled":
    case "expired":
      return { ...base, status: "CANCELLED", message: order.status === "expired" ? "La máquina no recibió el pago a tiempo." : "Cancelado en la máquina." };
    case "failed":
      return { ...base, status: "REJECTED", message: "El pago fue rechazado en la máquina." };
    case "refunded":
      return { ...base, status: "APPROVED" };
    default:
      return null; // created, at_terminal, action_required: sigue pendiente
  }
}

export function mercadoPagoProvider(token: string): PaymentProvider {
  const terminals: TerminalProvider = {
    name: "mercadopago",
    async charge({ terminalId, amount, reference, idempotencyKey }) {
      const order = await mpRequest<MpOrder>("/v1/orders", {
        token,
        idempotencyKey,
        body: { type: "point", external_reference: reference, transactions: { payments: [{ amount: amount.toFixed(2) }] }, config: { point: { terminal_id: terminalId, print_on_terminal: "no_ticket" } } },
      });
      if (!order.id) throw new PaymentProviderError("Mercado Pago no creó la orden en la máquina.");
      return { providerId: order.id };
    },
    async status(providerId) {
      return orderResult(await mpRequest<MpOrder>(`/v1/orders/${encodeURIComponent(providerId)}`, { token }));
    },
    async reverse(providerId) {
      try {
        await mpRequest<MpOrder>(`/v1/orders/${encodeURIComponent(providerId)}/refund`, { token, body: {}, idempotencyKey: `rev_${providerId}` });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "No se pudo reversar." };
      }
    },
    async cancel(providerId) {
      try {
        await mpRequest<MpOrder>(`/v1/orders/${encodeURIComponent(providerId)}/cancel`, { token, body: {}, idempotencyKey: `cancel_${providerId}` });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "No se pudo cancelar." };
      }
    },
    async listTerminals() {
      const res = await mpRequest<{ data?: { terminals?: Array<{ id?: string; pos_id?: number; external_pos_id?: string; operating_mode?: string }> } }>("/terminals/v1/list?limit=50", { token });
      return (res.data?.terminals ?? [])
        .filter((t) => t.id)
        .map((t): TerminalInfo => ({ id: t.id as string, label: t.external_pos_id || `Point ${String(t.id).slice(-6)}`, status: t.operating_mode === "PDV" ? "ONLINE" : "UNKNOWN" }));
    },
    async terminalStatus(terminalId) {
      const list = await this.listTerminals();
      const found = list.find((t) => t.id === terminalId);
      return found ? found.status : "OFFLINE";
    },
  };

  return {
    key: "mercadopago",
    async createOnlineCharge(input: OnlineChargeInput): Promise<OnlineCharge> {
      const pref = await mpRequest<{ id?: string; init_point?: string }>("/checkout/preferences", {
        token,
        idempotencyKey: input.idempotencyKey,
        body: {
          items: [{ id: input.reference, title: input.title.slice(0, 250), quantity: 1, unit_price: input.amount, currency_id: "CLP" }],
          external_reference: input.reference,
          notification_url: input.notificationUrl,
          back_urls: { success: input.returnUrl, pending: input.returnUrl, failure: input.returnUrl },
          auto_return: "approved",
          ...(input.payerEmail ? { payer: { email: input.payerEmail } } : {}),
          ...(input.expiresAt ? { expires: true, expiration_date_to: input.expiresAt.toISOString() } : {}),
          statement_descriptor: "ZENSYA",
        },
      });
      if (!pref.id || !pref.init_point) throw new PaymentProviderError("Mercado Pago no entregó el enlace de pago.");
      return { externalId: pref.id, checkoutUrl: pref.init_point };
    },
    async getPayment(externalPaymentId) {
      try {
        return toRemote(await mpRequest<MpPayment>(`/v1/payments/${encodeURIComponent(externalPaymentId)}`, { token }));
      } catch (error) {
        if (error instanceof PaymentProviderError && error.status === 404) return null;
        throw error;
      }
    },
    async findByReference(reference) {
      const res = await mpRequest<{ results?: MpPayment[] }>(`/v1/payments/search?external_reference=${encodeURIComponent(reference)}&sort=date_created&criteria=desc`, { token });
      return (res.results ?? []).map(toRemote);
    },
    async refund(externalPaymentId, amount, idempotencyKey): Promise<RefundResult> {
      const r = await mpRequest<{ id?: number | string; amount?: number; status?: string }>(`/v1/payments/${encodeURIComponent(externalPaymentId)}/refunds`, {
        token,
        idempotencyKey,
        body: amount === null ? {} : { amount },
      });
      return { externalRefundId: String(r.id ?? ""), amount: Math.round(Number(r.amount ?? amount ?? 0)), status: r.status === "approved" ? "APPROVED" : r.status === "rejected" ? "REJECTED" : "PENDING" };
    },
    terminals: () => terminals,
  };
}

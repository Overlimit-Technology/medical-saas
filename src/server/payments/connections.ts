import type { PaymentConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/secretBox";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";
import { PROVIDER_LABEL, type ProviderKey } from "@/lib/payments/rules";
import { mercadoPagoProvider, mercadoPagoRefresh, type MercadoPagoTokens } from "./providers/mercadoPago";
import { simulatedPaymentProvider } from "./providers/simulated";
import { klapProvider } from "./providers/klap";
import { PaymentProviderError, type PaymentProvider } from "./types";

/**
 * 3.1 · Conexiones de pago por sede. Los tokens se guardan cifrados (CREDENTIALS_ENCRYPTION_KEY) y solo se
 * descifran en el servidor para llamar al proveedor. Al navegador va solo el estado y el nombre de la cuenta.
 */
export const appOrigin = () => configuredAppOrigin() ?? "http://localhost:3000";

/** El modo de prueba nunca se ofrece en producción, salvo que se habilite a propósito. */
export const simulatedAllowed = () => process.env.NODE_ENV !== "production" || process.env.PAYMENTS_ALLOW_SIMULATED === "1";

export function mercadoPagoAppConfig() {
  const clientId = process.env.MP_CLIENT_ID?.trim();
  const clientSecret = process.env.MP_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const ORDER: ProviderKey[] = ["mercadopago", "klap", "simulado"];

export async function activePaymentConnection(clinicId: string) {
  const rows = await prisma.paymentConnection.findMany({ where: { clinicId, status: "CONNECTED" } });
  const usable = rows.filter((r) => r.provider !== "simulado" || simulatedAllowed());
  return usable.sort((a, b) => ORDER.indexOf(a.provider as ProviderKey) - ORDER.indexOf(b.provider as ProviderKey))[0] ?? null;
}

/** Renueva el token de Mercado Pago si vence en menos de 7 días. */
async function freshMercadoPagoToken(conn: PaymentConnection): Promise<string> {
  const token = decryptSecret(conn.accessTokenEnc);
  if (!token) throw new PaymentProviderError("La conexión con Mercado Pago no tiene acceso guardado. Vuelve a conectarla.", "AUTH");
  const soon = Date.now() + 7 * 86_400_000;
  if (!conn.tokenExpiresAt || conn.tokenExpiresAt.getTime() > soon) return token;
  const refresh = decryptSecret(conn.refreshTokenEnc);
  const app = mercadoPagoAppConfig();
  if (!refresh || !app) return token;
  try {
    const t = await mercadoPagoRefresh({ ...app, refreshToken: refresh });
    await prisma.paymentConnection.update({ where: { id: conn.id }, data: tokenData(t) });
    return t.accessToken;
  } catch (error) {
    await prisma.paymentConnection.update({ where: { id: conn.id }, data: { lastError: error instanceof Error ? error.message.slice(0, 300) : "No se pudo renovar el acceso." } });
    return token;
  }
}

const tokenData = (t: MercadoPagoTokens) => ({
  accessTokenEnc: encryptSecret(t.accessToken),
  refreshTokenEnc: t.refreshToken ? encryptSecret(t.refreshToken) : null,
  publicKey: t.publicKey,
  tokenExpiresAt: t.expiresAt,
  liveMode: t.liveMode,
  lastError: null,
});

export async function providerForConnection(conn: PaymentConnection): Promise<PaymentProvider> {
  switch (conn.provider) {
    case "mercadopago":
      return mercadoPagoProvider(await freshMercadoPagoToken(conn));
    case "klap":
      return klapProvider({ origin: appOrigin() });
    case "simulado":
      if (!simulatedAllowed()) throw new PaymentProviderError("El modo de prueba no está disponible aquí.", "NOT_READY", 501);
      return simulatedPaymentProvider({ origin: appOrigin() });
    default:
      throw new PaymentProviderError("Proveedor de pagos desconocido.", "INVALID", 400);
  }
}

export async function clinicPaymentProvider(clinicId: string) {
  const connection = await activePaymentConnection(clinicId);
  if (!connection) return null;
  return { connection, provider: await providerForConnection(connection) };
}

export async function saveMercadoPagoConnection(clinicId: string, userId: string, tokens: MercadoPagoTokens, account: { id: string; label: string }) {
  const data = { status: "CONNECTED", accountId: account.id || tokens.userId, accountLabel: account.label, connectedById: userId, connectedAt: new Date(), ...tokenData(tokens) };
  return prisma.paymentConnection.upsert({ where: { clinicId_provider: { clinicId, provider: "mercadopago" } }, create: { clinicId, provider: "mercadopago", ...data }, update: data });
}

export async function saveSimpleConnection(clinicId: string, userId: string, provider: "klap" | "simulado") {
  const data = { status: "CONNECTED", accountLabel: PROVIDER_LABEL[provider], connectedById: userId, connectedAt: new Date(), liveMode: provider !== "simulado", lastError: null };
  return prisma.paymentConnection.upsert({ where: { clinicId_provider: { clinicId, provider } }, create: { clinicId, provider, ...data }, update: data });
}

export async function disconnectPaymentConnection(clinicId: string, provider: string) {
  return prisma.paymentConnection.updateMany({
    where: { clinicId, provider },
    data: { status: "DISCONNECTED", accessTokenEnc: null, refreshTokenEnc: null, tokenExpiresAt: null },
  });
}

export type PublicPaymentConnection = { provider: string; label: string; status: string; accountLabel: string | null; liveMode: boolean; connectedAt: string; lastError: string | null };

export function toPublicPaymentConnection(c: PaymentConnection): PublicPaymentConnection {
  return {
    provider: c.provider,
    label: PROVIDER_LABEL[c.provider as ProviderKey] ?? c.provider,
    status: c.status,
    accountLabel: c.accountLabel,
    liveMode: c.liveMode,
    connectedAt: c.connectedAt.toISOString(),
    lastError: c.lastError,
  };
}

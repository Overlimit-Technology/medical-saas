import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { appOrigin, mercadoPagoAppConfig, saveMercadoPagoConnection } from "@/server/payments/connections";
import { mercadoPagoAccount, mercadoPagoExchangeCode } from "@/server/payments/providers/mercadoPago";

export const dynamic = "force-dynamic";

const back = (query: string) => NextResponse.redirect(`${appOrigin()}/configuracion/pagos?${query}`);

/** 3.1 · Vuelta de Mercado Pago: canjea el código, guarda el token cifrado y deja la cuenta conectada. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const session = await requireClinicSession().catch(() => null);
  if (!session) return back(`error=${encodeURIComponent("Tu sesión terminó. Vuelve a ingresar y conecta de nuevo.")}`);
  try {
    requireRole(session, ["ADMIN"]);
  } catch {
    return back(`error=${encodeURIComponent("Solo Administración puede conectar pagos.")}`);
  }
  const saved = (await cookies()).get("zs_mp_state")?.value ?? "";
  const [state, clinicId] = saved.split(".");
  if (!state || state !== url.searchParams.get("state") || clinicId !== session.clinicId) return back(`error=${encodeURIComponent("La autorización no coincide. Intenta conectar de nuevo.")}`);
  const code = url.searchParams.get("code");
  const app = mercadoPagoAppConfig();
  if (!code || !app) return back(`error=${encodeURIComponent(url.searchParams.get("error_description") ?? "Mercado Pago no autorizó la conexión.")}`);
  try {
    const tokens = await mercadoPagoExchangeCode({ ...app, code, redirectUri: `${appOrigin()}/api/payments/mercadopago/callback` });
    const account = await mercadoPagoAccount(tokens.accessToken).catch(() => ({ id: tokens.userId, label: `Cuenta ${tokens.userId}` }));
    await saveMercadoPagoConnection(session.clinicId, session.userId, tokens, account);
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "payments_connect", summary: `Conectó Mercado Pago (${account.label})`, entityType: "payment_connection" }, req);
    const res = back("ok=mercadopago");
    res.cookies.delete("zs_mp_state");
    return res;
  } catch (error) {
    return back(`error=${encodeURIComponent(error instanceof Error ? error.message : "No se pudo conectar Mercado Pago.")}`);
  }
}

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { appOrigin } from "@/server/payments/connections";
import { GoogleReputationService } from "@/server/crm/google/GoogleReputationService";

export const dynamic = "force-dynamic";

const back = (query: string) => NextResponse.redirect(`${appOrigin()}/crm/reputacion?${query}`);

/** XC07 · Vuelta de Google: canjea el código, guarda el token cifrado y pide elegir la ficha si hay varias. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const session = await requireClinicSession().catch(() => null);
  if (!session) return back(`error=${encodeURIComponent("Tu sesión terminó. Vuelve a ingresar y conecta de nuevo.")}`);
  try {
    requireRole(session, ["ADMIN"]);
  } catch {
    return back(`error=${encodeURIComponent("Solo Administración puede conectar Google.")}`);
  }
  const [state, clinicId] = ((await cookies()).get("zs_google_state")?.value ?? "").split(".");
  if (!state || state !== url.searchParams.get("state") || clinicId !== session.clinicId) return back(`error=${encodeURIComponent("La autorización no coincide. Intenta conectar de nuevo.")}`);
  const code = url.searchParams.get("code");
  if (!code) return back(`error=${encodeURIComponent(url.searchParams.get("error") === "access_denied" ? "No se autorizó el acceso en Google." : "Google no autorizó la conexión.")}`);
  try {
    const r = await GoogleReputationService.finishOAuth({ clinicId: session.clinicId, userId: session.userId, code, redirectUri: `${appOrigin()}/api/crm/google/callback` });
    const res = back(r.status === "CONNECTED" ? "ok=google" : "elegir=ubicacion");
    res.cookies.delete("zs_google_state");
    return res;
  } catch (error) {
    return back(`error=${encodeURIComponent(error instanceof Error ? error.message : "No se pudo conectar Google.")}`);
  }
}

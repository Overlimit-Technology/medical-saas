import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { appOrigin } from "@/server/payments/connections";
import { googleAuthorizeUrl, googleOAuthApp } from "@/server/crm/google/googleApi";

export const dynamic = "force-dynamic";

/** XC07 · «Conectar Google» en CRM › Reputación: lleva a la autorización de Google (business.manage). Solo ADMIN. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const app = googleOAuthApp();
    if (!app) return NextResponse.redirect(`${appOrigin()}/crm/reputacion?error=${encodeURIComponent("Falta configurar el cliente de Google de Zensya.")}`);
    const state = randomBytes(24).toString("base64url");
    const res = NextResponse.redirect(googleAuthorizeUrl({ clientId: app.clientId, redirectUri: `${appOrigin()}/api/crm/google/callback`, state }));
    res.cookies.set("zs_google_state", `${state}.${session.clinicId}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/crm/google", maxAge: 600 });
    return res;
  } catch (error) {
    return apiError(error, "No se pudo iniciar la conexión con Google.");
  }
}

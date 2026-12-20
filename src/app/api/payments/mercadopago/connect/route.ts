import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { appOrigin, mercadoPagoAppConfig } from "@/server/payments/connections";
import { mercadoPagoAuthorizeUrl } from "@/server/payments/providers/mercadoPago";

export const dynamic = "force-dynamic";

/** 3.1 · «Conectar Mercado Pago»: lleva a la autorización de Mercado Pago (OAuth). Solo ADMIN. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const app = mercadoPagoAppConfig();
    if (!app) return NextResponse.redirect(`${appOrigin()}/configuracion/pagos?error=${encodeURIComponent("Falta configurar la aplicación de Mercado Pago de Zensya (MP_CLIENT_ID y MP_CLIENT_SECRET).")}`);
    const state = randomBytes(24).toString("base64url");
    const res = NextResponse.redirect(mercadoPagoAuthorizeUrl({ clientId: app.clientId, redirectUri: `${appOrigin()}/api/payments/mercadopago/callback`, state }));
    res.cookies.set("zs_mp_state", `${state}.${session.clinicId}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/payments/mercadopago", maxAge: 600 });
    return res;
  } catch (error) {
    return apiError(error, "No se pudo iniciar la conexión con Mercado Pago.");
  }
}

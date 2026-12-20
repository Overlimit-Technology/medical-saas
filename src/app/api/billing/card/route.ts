import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { configuredAppOrigin, trustedAppOrigin } from "@/server/http/trustedOrigin";
import { startCardRegister } from "@/server/billing/SubscriptionBillingService";

export const dynamic = "force-dynamic";

/** 3.5 · Registrar o cambiar la tarjeta para el cargo automático (Flow). Solo ADMIN. Devuelve la página de Flow. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const origin = trustedAppOrigin(req) ?? configuredAppOrigin();
    if (!origin) return NextResponse.json({ ok: false, error: "Falta la dirección pública de la app (APP_PUBLIC_URL)." }, { status: 503 });
    const start = await startCardRegister({ clinicId: session.clinicId, returnUrl: `${origin}/api/billing/card/return` });
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "card_register_start", summary: "Inició el registro de la tarjeta para la suscripción.", entityType: "subscription" }, req);
    return NextResponse.json({ ok: true, url: start.url });
  } catch (error) {
    return apiError(error, "No se pudo iniciar el registro de la tarjeta.");
  }
}

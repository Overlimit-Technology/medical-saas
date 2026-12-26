import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { WebhookError, WebhookService } from "@/server/webhooks/WebhookService";

export const dynamic = "force-dynamic";

/** POST · envía un evento «ping» firmado al destino y devuelve lo que respondió. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await requireFeature(session.clinicId, "api_webhooks");
    if (await isRateLimitedShared(`webhook-test:${session.clinicId}`, 60_000, 10)) return NextResponse.json({ ok: false, error: "Espera un minuto antes de volver a probar." }, { status: 429 });
    return NextResponse.json({ ok: true, result: await WebhookService.test(session.clinicId, params.id) });
  } catch (error) {
    if (error instanceof WebhookError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo probar el webhook.");
  }
}

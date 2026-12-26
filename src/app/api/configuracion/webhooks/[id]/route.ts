import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { WebhookError, WebhookService } from "@/server/webhooks/WebhookService";

export const dynamic = "force-dynamic";

/** PATCH {active} · pausa o reactiva un destino. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = z.object({ active: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Solicitud inválida." }, { status: 400 });
    await WebhookService.setActive(session.clinicId, params.id, parsed.data.active, session.userId, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof WebhookError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo actualizar el webhook.");
  }
}

/** DELETE · elimina el destino y su historial de envíos. */
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await WebhookService.remove(session.clinicId, params.id, session.userId, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof WebhookError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo eliminar el webhook.");
  }
}

import { NextResponse } from "next/server";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse, originOf } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST { at? } -> envía ahora o programa. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const body = (await req.json().catch(() => ({}))) as { at?: string | null };
    const item = await EmailCampaignsService.send(session, params.id, body, originOf(req));
    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "campanas", action: "campaign_sent", entityType: "email_campaign", entityId: params.id, summary: body.at ? "Programó el envío de una campaña de correo" : "Envió una campaña de correo" },
      req
    );
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo enviar la campaña.");
  }
}

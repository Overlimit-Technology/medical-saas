import { NextResponse } from "next/server";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET -> campañas de correo de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await EmailCampaignsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las campañas.");
  }
}

/** POST { name?, templateId? } -> crea un borrador. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const body = (await req.json().catch(() => ({}))) as { name?: string; templateId?: string | null; libraryKey?: string | null };
    const item = await EmailCampaignsService.create(session, body);
    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "campanas", action: "campaign_created", entityType: "email_campaign", entityId: (item as { id?: string }).id ?? null, summary: `Creó la campaña «${(item as { name?: string }).name ?? body.name ?? "sin nombre"}»` },
      req
    );
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear la campaña.");
  }
}

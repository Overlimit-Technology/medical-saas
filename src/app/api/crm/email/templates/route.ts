import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await EmailCampaignsService.templates(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las plantillas.");
  }
}

/** POST { name, subject?, design } -> guarda un diseño como plantilla. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await EmailCampaignsService.saveTemplate(session, await req.json()) }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la plantilla.");
  }
}


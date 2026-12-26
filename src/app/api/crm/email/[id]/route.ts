import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string }> };

export async function GET(_req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, item: await EmailCampaignsService.get(session, params.id) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar la campaña.");
  }
}

/** PATCH -> guarda el borrador (nombre, asunto, diseño y audiencia). */
export async function PATCH(req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await EmailCampaignsService.save(session, params.id, await req.json());
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la campaña.");
  }
}

export async function DELETE(_req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await EmailCampaignsService.remove(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo eliminar la campaña.");
  }
}



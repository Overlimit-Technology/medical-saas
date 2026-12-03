import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CrmCampaignsService } from "@/server/crm/CrmCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** PUT -> guarda la campaña completa (plan y resultados). */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const item = await CrmCampaignsService.update(session, params.id, await req.json().catch(() => null), req);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la campaña.");
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await CrmCampaignsService.remove(session, params.id, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo eliminar la campaña.");
  }
}

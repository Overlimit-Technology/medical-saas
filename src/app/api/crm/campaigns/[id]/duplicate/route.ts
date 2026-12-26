import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CrmCampaignsService } from "@/server/crm/CrmCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST -> copia la campaña como borrador, sin fechas ni resultados. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await CrmCampaignsService.duplicate(session, params.id, req) }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo duplicar la campaña.");
  }
}

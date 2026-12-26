import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST -> copia la campaña como borrador. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await EmailCampaignsService.duplicate(session, params.id) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo duplicar.");
  }
}

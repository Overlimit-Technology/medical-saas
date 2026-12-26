import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST -> cancela una campaña programada o en envío. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: (await EmailCampaignsService.cancel(session, params.id), null) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cancelar.");
  }
}

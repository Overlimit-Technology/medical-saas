import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse, originOf } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST { at? } -> envía ahora o programa. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await EmailCampaignsService.send(session, params.id, (await req.json().catch(() => ({}))) as { at?: string | null }, originOf(req)) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo enviar la campaña.");
  }
}

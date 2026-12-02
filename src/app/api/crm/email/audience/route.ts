import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST { list, tags } -> listas disponibles y cuántos recibirían. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await EmailCampaignsService.audiencePreview(session, await req.json().catch(() => ({}))) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo calcular la audiencia.");
  }
}


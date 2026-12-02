import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET -> contactos dados de baja de las comunicaciones (no reciben campañas). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await EmailCampaignsService.suppressions(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las bajas.");
  }
}

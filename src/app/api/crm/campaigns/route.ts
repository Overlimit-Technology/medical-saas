import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CrmCampaignsService } from "@/server/crm/CrmCampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET -> campañas de la sede (plan + difusiones de correo). Ver: quien tiene Interesados. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await CrmCampaignsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las campañas.");
  }
}

/** POST -> crea una campaña. Administración o permiso de Interesados, igual que las difusiones. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const item = await CrmCampaignsService.create(session, await req.json().catch(() => null), req);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear la campaña.");
  }
}

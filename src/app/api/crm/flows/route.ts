import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/crm/flows -> flujos de la sede con sus cifras. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, items: await FlowsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las automatizaciones.");
  }
}

/** POST /api/crm/flows -> crea un flujo en borrador. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await FlowsService.save(session, null, await req.json()) }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear el flujo.");
  }
}

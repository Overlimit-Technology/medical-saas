import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET -> versiones guardadas del flujo. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, items: await FlowsService.versions(session, params.id) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las versiones.");
  }
}

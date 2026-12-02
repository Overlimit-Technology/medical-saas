import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CaptureService } from "@/server/crm/CaptureService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/crm/links -> enlaces cortos y QR de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await CaptureService.listLinks(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar los enlaces.");
  }
}

/** POST /api/crm/links -> crea un enlace (solo administración). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await CaptureService.saveLink(session, null, await req.json()) }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear el enlace.");
  }
}

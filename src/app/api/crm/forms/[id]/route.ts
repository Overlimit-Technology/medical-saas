import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CaptureService } from "@/server/crm/CaptureService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await CaptureService.saveForm(session, params.id, await req.json()) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar el formulario.");
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await CaptureService.deleteForm(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo eliminar el formulario.");
  }
}

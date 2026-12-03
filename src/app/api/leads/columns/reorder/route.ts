import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "edit");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    if (!Array.isArray(body.orderedIds)) {
      return NextResponse.json({ ok: false, error: "orderedIds es obligatorio." }, { status: 400 });
    }
    await LeadsService.reorderColumns(session.clinicId, body.orderedIds);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return apiError(e, "Error al reordenar columnas.");
  }
}

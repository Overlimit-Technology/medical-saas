import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "create");
    requireRole(session, ["ADMIN"], "LEADS");
    if (session.role !== "ADMIN") {
      return NextResponse.json({ ok: false, error: "Solo administradores pueden ejecutar seed." }, { status: 403 });
    }
    const body = await req.json();
    const result = await LeadsService.seed(session.clinicId, body);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: unknown) {
    return apiError(e, "Error al ejecutar seed.");
  }
}

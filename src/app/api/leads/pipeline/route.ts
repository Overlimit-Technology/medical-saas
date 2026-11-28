import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const data = await LeadsService.getFullPipeline(session.clinicId);
    return NextResponse.json({ ok: true, ...data });
  } catch (e: unknown) {
    return apiError(e, "Error al cargar pipeline.");
  }
}

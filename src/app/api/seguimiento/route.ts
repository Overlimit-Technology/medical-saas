import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { SeguimientoService } from "@/server/seguimiento/SeguimientoService";

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "SEGUIMIENTO");

    const [items, stats] = await Promise.all([
      SeguimientoService.list(session.clinicId),
      SeguimientoService.stats(session.clinicId),
    ]);

    return NextResponse.json({ ok: true, items, stats });
  } catch (error) {
    return apiError(error, "Failed to load seguimiento");
  }
}

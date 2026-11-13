import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { PagosService } from "@/server/caja/PagosService";

export async function GET() {
  try {
    const session = await requireClinicSession();
    // Lo usan la caja y el formulario de cita (planes de sesiones).
    requireRole(session, ["ADMIN"], ["CAJA", "AGENDA", "TREATMENTS"]);

    const items = await PagosService.listTreatments(session.clinicId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "Failed to load treatments");
  }
}

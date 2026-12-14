import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { loadOverdueControls } from "@/server/seguimiento/controls";

export const dynamic = "force-dynamic";

/** GET /api/seguimiento/controles · CR04: pacientes con el control vencido y sin hora agendada. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "SEGUIMIENTO");
    const rows = await loadOverdueControls(session.clinicId);
    return NextResponse.json({
      ok: true,
      items: rows.map((r) => ({
        patientId: r.patientId,
        patientName: `${r.patient.firstName} ${r.patient.lastName}`.trim(),
        phone: r.patient.phone,
        treatmentName: r.treatmentName,
        lastDate: r.lastDate,
        dueDate: r.dueDate,
        overdueDays: r.overdueDays,
      })),
    });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los controles vencidos.");
  }
}

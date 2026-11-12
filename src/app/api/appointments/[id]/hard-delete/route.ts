import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "AGENDA");

    await AppointmentsService.hardDelete(params.id, session.clinicId, session.userId);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo eliminar la cita.");
  }
}

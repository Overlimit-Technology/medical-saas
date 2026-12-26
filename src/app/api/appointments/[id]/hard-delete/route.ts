import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "delete");
    requireRole(session, ["ADMIN"], "AGENDA");

    await AppointmentsService.hardDelete(params.id, session.clinicId, session.userId);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo eliminar la cita.");
  }
}

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

/**
 * 1.5 · El detalle de cita antiguo ya no existe. Con Agenda, la cita se abre en su panel con las fichas a la vista;
 * sin Agenda (profesional con historia clínica), en la ficha del paciente, pestaña de historia clínica filtrada por la cita.
 */
export default async function AppointmentRedirectPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  const sa = session.isSuperAdmin === true;
  const id = encodeURIComponent(params.id);
  if (hasPermission(session.role, session.permissions, "AGENDA", sa)) redirect(`/agenda?cita=${id}&ver=fichas`);
  if (hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa)) {
    const appt = await prisma.appointment.findFirst({
      where: { id: params.id, clinicId: session.clinicId, ...(session.role === "DOCTOR" ? { doctorId: session.userId } : {}) },
      select: { patientId: true },
    });
    if (appt) redirect(`/pacientes/${appt.patientId}?tab=clinica&cita=${id}`);
  }
  redirect("/sin-acceso");
}

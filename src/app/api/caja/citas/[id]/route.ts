import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { legacyCashGone } from "@/server/caja/legacyCash";

/**
 * Cobro de una cita desde la Caja (QA sesión 10). Solo pide el permiso CAJA (o Administrador),
 * no AGENDA: así el perfil Contador puede cobrar. Devuelve únicamente lo necesario para cobrar
 * (nombre del paciente, profesional, box, estado de pago y tratamientos), nada clínico.
 */

type Item = NonNullable<Awaited<ReturnType<typeof AppointmentsService.getById>>>;

function toCharge(item: Item) {
  return {
    id: item.id,
    startAt: item.startAt,
    status: item.status,
    patient: { id: item.patient.id, firstName: item.patient.firstName, lastName: item.patient.lastName },
    doctorId: item.doctorId,
    doctor: { email: item.doctor.email, profile: item.doctor.profile ? { firstName: item.doctor.profile.firstName, lastName: item.doctor.profile.lastName } : null },
    box: { name: item.box.name },
    paymentStatus: item.paymentStatus,
    paymentEntry: item.paymentEntry
      ? { status: item.paymentEntry.status, amount: item.paymentEntry.amount, treatment: item.paymentEntry.treatment }
      : null,
    treatment: item.treatment,
    treatmentPlan: item.treatmentPlan ? { treatments: item.treatmentPlan.treatments } : null,
  };
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CAJA");
    const item = await AppointmentsService.getById({ id: params.id, clinicId: session.clinicId });
    if (!item) return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    return NextResponse.json({ ok: true, item: toCharge(item) });
  } catch (error) {
    return apiError(error, "No se pudo abrir la cita.");
  }
}

/** POST: cobro de la cita en el modelo antiguo -> 410. Desde 1.4 la cita se cobra en la caja por turno (/api/caja/ventas). */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "edit");
    requireRole(session, ["ADMIN"], "CAJA");
    const exists = await AppointmentsService.getById({ id: params.id, clinicId: session.clinicId });
    if (!exists) return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    return legacyCashGone();
  } catch (error) {
    return apiError(error, "No se pudo registrar el cobro.");
  }
}

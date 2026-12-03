import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { publish } from "@/server/realtime/bus";

/**
 * Cobro de una cita desde la Caja (QA sesión 10). Solo pide el permiso CAJA (o Administrador),
 * no AGENDA: así el perfil Contador puede cobrar. Devuelve únicamente lo necesario para cobrar
 * (nombre del paciente, profesional, box, estado de pago y tratamientos), nada clínico.
 */
const chargeSchema = z.object({
  paymentStatus: z.enum(["PAID", "PENDING"]),
  paymentTreatmentId: z.string().min(1),
  paymentAmount: z.coerce.number().positive(),
  paymentMethod: z.enum(["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"]).optional().nullable(),
  paymentNotes: z.string().max(250).optional().nullable(),
});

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
    treatmentPlan: item.treatmentPlan ? { treatments: item.treatmentPlan.treatments } : null,
  };
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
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

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "edit");
    requireRole(session, ["ADMIN"], "CAJA");
    const parsed = chargeSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa el tratamiento y el monto." }, { status: 400 });
    const exists = await AppointmentsService.getById({ id: params.id, clinicId: session.clinicId });
    if (!exists) return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    const item = await AppointmentsService.updatePayment(params.id, {
      clinicId: session.clinicId,
      treatmentId: parsed.data.paymentTreatmentId,
      status: parsed.data.paymentStatus,
      amount: parsed.data.paymentAmount,
      method: parsed.data.paymentMethod,
      notes: parsed.data.paymentNotes ?? null,
    });
    await publish(session.clinicId, "cash");
    return NextResponse.json({ ok: true, item: toCharge(item) });
  } catch (error) {
    return apiError(error, "No se pudo registrar el cobro.");
  }
}

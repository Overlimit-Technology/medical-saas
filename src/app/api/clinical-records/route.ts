import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { ClinicalRecordsService } from "@/server/clinical-records/ClinicalRecordsService";

const createSchema = z.object({
  appointmentId: z.string().min(1).nullable().optional(),
  templateId: z.string().min(1),
  patientId: z.string().min(1),
  values: z.array(
    z.object({
      fieldId: z.string().min(1),
      value: z.string(),
    })
  ),
});

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);

    const { searchParams } = new URL(req.url);
    const appointmentId = searchParams.get("appointmentId");
    const patientId = searchParams.get("patientId");

    if (appointmentId) {
      const appointment = await prisma.appointment.findFirst({ where: { id: appointmentId, clinicId: session.clinicId }, select: { patientId: true } });
      if (!appointment) throw new Error("Cita no encontrada.");
      await requireCareAccess(session, appointment.patientId);
      const items = await ClinicalRecordsService.listByAppointment(session, appointmentId);
      if (items.length) await logClinicalAccess(session, "fichas", { appointment: appointmentId });
      return NextResponse.json({ ok: true, items });
    }

    if (patientId) {
      await requireCareAccess(session, patientId);
      const items = await ClinicalRecordsService.listByPatient(session, patientId);
      if (items.length) await logClinicalAccess(session, "fichas", { patient: patientId });
      return NextResponse.json({ ok: true, items });
    }

    return NextResponse.json({ ok: false, error: "appointmentId o patientId requerido." }, { status: 400 });
  } catch (error) {
    return clinicalError(error, "No se pudieron cargar las fichas.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CLINICAL_VISITS", "create");
    requireRole(session.role, ["DOCTOR"]);

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    await requireClinicalUnlock(session);
    await requireCareAccess(session, parsed.data.patientId);
    const item = await ClinicalRecordsService.create(session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return clinicalError(error, "No se pudo guardar la ficha.");
  }
}

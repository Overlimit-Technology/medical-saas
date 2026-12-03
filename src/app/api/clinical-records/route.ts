import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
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
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    const { searchParams } = new URL(req.url);
    const appointmentId = searchParams.get("appointmentId");
    const patientId = searchParams.get("patientId");

    if (appointmentId) {
      const items = await ClinicalRecordsService.listByAppointment(session.clinicId, appointmentId);
      if (items.length) await logClinicalAccess(session, "fichas", { appointment: appointmentId });
      return NextResponse.json({ ok: true, items });
    }

    if (patientId) {
      const items = await ClinicalRecordsService.listByPatient(session.clinicId, patientId);
      if (items.length) await logClinicalAccess(session, "fichas", { patient: patientId });
      return NextResponse.json({ ok: true, items });
    }

    return NextResponse.json({ ok: false, error: "appointmentId o patientId requerido." }, { status: 400 });
  } catch (error) {
    return apiError(error, "Error al cargar fichas.");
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

    const item = await ClinicalRecordsService.create(session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "Error al crear ficha.");
  }
}

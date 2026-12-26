import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { consultationTypeSchema } from "@/server/consultations/consultationSchemas";

/** Cambia el tipo de una atención ya empezada, sin perder lo escrito. */
export async function PUT(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);
    const parsed = consultationTypeSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige el tipo de atención." }, { status: 400 });
    const { patientId, ...item } = await ConsultationsService.changeType({ clinicId: session.clinicId, doctorId: session.userId, appointmentId: params.appointmentId, key: parsed.data.attentionTypeKey });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action: "EDIT", resource: "consultation.type", resourceId: params.appointmentId, req });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudo cambiar el tipo de atención.");
  }
}

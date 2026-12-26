import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";

/** Salir de una atención que se abrió por error, sin haber escrito nada. */
export async function POST(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);
    const { patientId } = await ConsultationsService.leave({ clinicId: session.clinicId, doctorId: session.userId, appointmentId: params.appointmentId });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action: "EDIT", resource: "consultation.leave", resourceId: params.appointmentId, req });
    return NextResponse.json({ ok: true, item: { left: true } });
  } catch (error) {
    return clinicalError(error, "No se pudo salir de la atención.");
  }
}

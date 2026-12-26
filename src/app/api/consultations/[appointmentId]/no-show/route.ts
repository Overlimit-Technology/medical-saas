import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";

/** La persona no vino: se marca sin abrir la atención. */
export async function POST(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);
    const { patientId } = await ConsultationsService.noShow({ clinicId: session.clinicId, doctorId: session.userId, appointmentId: params.appointmentId });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action: "EDIT", resource: "consultation.no_show", resourceId: params.appointmentId, req });
    return NextResponse.json({ ok: true, item: { status: "NO_SHOW" } });
  } catch (error) {
    return clinicalError(error, "No se pudo marcar que no vino.");
  }
}

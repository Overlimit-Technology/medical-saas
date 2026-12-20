import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { PrescriptionError, PrescriptionService } from "@/server/prescriptions/PrescriptionService";

export const dynamic = "force-dynamic";

/** 4.1 · «Emitir receta»: PDF con la plantilla de la sede, guardado en Documentos y visible en el portal. */
export async function POST(req: Request, { params }: { params: { appointmentId: string } }) {
  try {
    const session = await requireClinicSession();
    await requireClinicalUnlock(session);
    const r = await PrescriptionService.issue(session, params.appointmentId);
    const patientId = (await PrescriptionService.forAppointment(session, params.appointmentId)).patientId;
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action: "EDIT", resource: "prescription", resourceId: r.prescription.id, req });
    return NextResponse.json({ ok: true, ...r });
  } catch (error) {
    if (error instanceof PrescriptionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return clinicalError(error, "No se pudo emitir la receta.");
  }
}

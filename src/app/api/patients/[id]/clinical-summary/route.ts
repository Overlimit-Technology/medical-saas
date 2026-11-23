import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";

// GET /api/patients/:id/clinical-summary -> resumen clinico para imprimir. Pide PIN y queda en el registro de accesos.
export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR", "ADMIN"]);
    await requireClinicalUnlock(session);

    const item = await ConsultationsService.patientSummary({ clinicId: session.clinicId, patientId: params.id });

    await ClinicalAccessService.log({
      clinicId: session.clinicId,
      patientId: params.id,
      userId: session.userId,
      action: "OPEN",
      resource: "patient.summary",
      resourceId: params.id,
      req,
    });

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudo generar el resumen clinico.");
  }
}

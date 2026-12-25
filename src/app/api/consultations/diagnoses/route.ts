import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";

export const dynamic = "force-dynamic";

/** Los diagnósticos que este profesional repite, para elegirlos sin escribir. No dice de quién fueron. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);
    return NextResponse.json({ ok: true, item: await ConsultationsService.usedDiagnoses({ clinicId: session.clinicId, doctorId: session.userId }) });
  } catch (error) {
    return clinicalError(error, "No se pudieron cargar los diagnósticos.");
  }
}

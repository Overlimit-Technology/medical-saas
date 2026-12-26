import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { canPerform } from "@/lib/permissions";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { requireCareOfVisit } from "@/server/clinical/CareAccess";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { historyFail } from "@/server/clinical/historyHttp";

export const dynamic = "force-dynamic";

/** Una atención firmada, tal como quedó, con sus correcciones. Acepta el id de la atención o el de su cita. */
export async function GET(req: Request, props: { params: Promise<{ visitId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    const { clinicId, userId } = session;

    const visitId = await ConsultationsService.signedVisitId(clinicId, params.visitId);
    if (!visitId) {
      // Pasa cuando marcan la cita como atendida y nadie escribió la atención: la pantalla ofrece escribirla.
      const cita = await prisma.appointment.findFirst({ where: { id: params.visitId, clinicId }, select: { id: true, patientId: true, doctorId: true } });
      const appointment = cita && { id: cita.id, patientId: cita.patientId, mine: session.role === "DOCTOR" && cita.doctorId === userId };
      return NextResponse.json({ ok: false, code: "NOT_SIGNED", error: "Esta atención no está firmada.", appointment }, { status: 404 });
    }

    await requireCareOfVisit(session, visitId);
    const [item, corrections] = await Promise.all([ConsultationsService.signedDocument({ clinicId, visitId }), ClinicalHistoryService.corrections(clinicId, visitId)]);
    await logClinicalAccess(session, "atencion_firmada", { visit: visitId });
    await ClinicalAccessService.log({ clinicId, patientId: item.patientId, userId, action: "OPEN", resource: "clinical_visit", resourceId: visitId, req });
    return NextResponse.json({ ok: true, item: { ...item, corrections, canCorrect: session.role === "DOCTOR" && canPerform(session, "CLINICAL_VISITS", "edit") } });
  } catch (error) {
    return historyFail(error, "No se pudo abrir la atención.");
  }
}

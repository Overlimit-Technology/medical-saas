import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { historyFail } from "@/server/clinical/historyHttp";

export const dynamic = "force-dynamic";

/** PA03 · Historial de cambios de la ficha del paciente (versiones, anexos y adjuntos). Solo personal clínico. */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    const patient = await prisma.patient.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    await requireCareAccess(session, patient.id);
    const [items, visits] = await Promise.all([ClinicalHistoryService.history(session.clinicId, patient.id, session.userId), ClinicalHistoryService.closedVisits(session.clinicId, patient.id, session.userId)]);
    await logClinicalAccess(session, "historial_cambios", { patient: patient.id });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: patient.id, userId: session.userId, action: "VIEW", resource: "clinical_history", resourceId: patient.id, req });
    return NextResponse.json({ ok: true, items, visits, canAddendum: session.role === "DOCTOR" });
  } catch (error) {
    return historyFail(error, "No se pudo cargar el historial de cambios.");
  }
}

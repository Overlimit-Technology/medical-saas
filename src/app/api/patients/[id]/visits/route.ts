import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { historyFail } from "@/server/clinical/historyHttp";

export const dynamic = "force-dynamic";

/** Atenciones firmadas de la persona, para abrirlas desde su ficha. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    const patient = await prisma.patient.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    await requireCareAccess(session, patient.id);
    const items = await ClinicalHistoryService.signedVisits(session.clinicId, patient.id, session.userId);
    await logClinicalAccess(session, "atenciones_firmadas", { patient: patient.id });
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return historyFail(error, "No se pudieron cargar las atenciones.");
  }
}

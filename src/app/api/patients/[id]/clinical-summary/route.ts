import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { canSeeClinical } from "@/lib/navigation";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { buildClinicalSnapshot, type SnapshotExam } from "@/lib/clinical/clinicalSnapshot";

// GET /api/patients/:id/clinical-summary -> resumen clinico para imprimir y (IA05) el resumen de un vistazo en JSON.
// Pide PIN y queda en el registro de accesos.
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    await requireCareAccess(session, params.id);

    const item = await ConsultationsService.patientSummary({ clinicId: session.clinicId, patientId: params.id, viewerId: session.userId });
    // Exámenes (GC04): si la tabla todavía no existe en esta base, el resumen sale sin ellos.
    const exams: SnapshotExam[] = await ExamOrdersService.list(session.clinicId, params.id)
      .then((orders) =>
        orders.map((o) => ({
          id: o.id,
          number: o.number,
          status: o.status,
          statusLabel: o.statusLabel,
          createdAt: o.createdAt,
          items: o.items.map((i) => i.name),
          outOfRange: o.results.some((r) => r.outOfRange),
          partial: o.progress.partial,
        })),
      )
      .catch(() => []);
    const snapshot = buildClinicalSnapshot({ background: item.background, visits: item.visits, plans: item.plans, exams });

    await ClinicalAccessService.log({
      clinicId: session.clinicId,
      patientId: params.id,
      userId: session.userId,
      action: "OPEN",
      resource: "patient.summary",
      resourceId: params.id,
      req,
    });

    return NextResponse.json({ ok: true, item, snapshot }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return clinicalError(error, "No se pudo generar el resumen clínico.");
  }
}

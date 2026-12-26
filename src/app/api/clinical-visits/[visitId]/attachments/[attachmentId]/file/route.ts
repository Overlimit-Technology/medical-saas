import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { requireCareOfVisit } from "@/server/clinical/CareAccess";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { historyFail } from "@/server/clinical/historyHttp";
import { imagingFileResponse } from "@/server/imaging/serveImaging";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA03 · Archivo de un adjunto de la atención, por la ruta autenticada (sin URL pública), con registro de acceso. */
export async function GET(
  _req: Request,
  props: { params: Promise<{ visitId: string; attachmentId: string }> }
) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    await requireCareOfVisit(session, params.visitId);
    const file = await ClinicalHistoryService.attachmentFile(session.clinicId, params.visitId, params.attachmentId);
    await logClinicalAccess(session, "adjunto_atencion", { patient: file.patientId, visit: params.visitId, attachment: params.attachmentId });
    return imagingFileResponse({ buffer: file.buffer, mime: file.mime }, file.name);
  } catch (error) {
    return historyFail(error, "No se pudo abrir el adjunto.");
  }
}

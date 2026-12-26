import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { documentFail, documentSession, fileResponse, unlockIfClinical } from "@/server/documents/documentsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA07 · PDF de un documento emitido (se ve dentro de la app; los clínicos piden PIN y quedan registrados). */
export async function GET(
  req: Request,
  props: { params: Promise<{ id: string; documentId: string }> }
) {
  const params = await props.params;
  try {
    const { session, actor, needsReason } = await documentSession("view", params.id);
    const meta = await prisma.patientDocument.findFirst({ where: { id: params.documentId, clinicId: session.clinicId, patientId: params.id, deletedAt: null }, select: { clinical: true } });
    if (!meta) return NextResponse.json({ ok: false, error: "Documento no encontrado." }, { status: 404 });
    await unlockIfClinical({ session, needsReason }, meta.clinical);
    const { row, buffer } = await PatientDocumentsService.file(session.clinicId, params.id, params.documentId, actor);
    if (row.clinical) await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: params.id, userId: session.userId, action: "VIEW", resource: "patient_document", resourceId: row.id, req });
    return fileResponse(buffer, row.title, row.mimeType);
  } catch (error) {
    return documentFail(error, "No se pudo abrir el documento.");
  }
}

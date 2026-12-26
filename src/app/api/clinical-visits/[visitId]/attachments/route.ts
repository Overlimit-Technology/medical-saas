import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareOfVisit } from "@/server/clinical/CareAccess";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { historyFail } from "@/server/clinical/historyHttp";
import { MAX_IMAGING_BYTES, TOO_BIG_MESSAGE } from "@/server/imaging/fileSignature";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA03 · Adjuntos de una atención (solo personal clínico). */
export async function GET(_req: Request, props: { params: Promise<{ visitId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    await requireCareOfVisit(session, params.visitId);
    const { items } = await ClinicalHistoryService.listAttachments(session.clinicId, params.visitId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return historyFail(error, "No se pudieron cargar los adjuntos.");
  }
}

/** Sube un PDF o imagen de un examen a la atención (multipart: file, name). */
export async function POST(req: Request, props: { params: Promise<{ visitId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    await requireCareOfVisit(session, params.visitId);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_IMAGING_BYTES + 1024 * 1024) return NextResponse.json({ ok: false, error: TOO_BIG_MESSAGE }, { status: 413 });
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Archivo no válido." }, { status: 400 });
    if (file.size > MAX_IMAGING_BYTES) return NextResponse.json({ ok: false, error: TOO_BIG_MESSAGE }, { status: 413 });
    const item = await ClinicalHistoryService.addAttachment({
      clinicId: session.clinicId,
      visitId: params.visitId,
      uploadedById: session.userId,
      uploaderRole: session.role,
      name: String(form.get("name") ?? file.name ?? ""),
      buffer: Buffer.from(await file.arrayBuffer()),
    });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: item.patientId, userId: session.userId, action: "EDIT", resource: "clinical_attachment", resourceId: params.visitId, req });
    return NextResponse.json({ ok: true, item: { id: item.id, name: item.name, mimeType: item.mimeType, sizeBytes: item.sizeBytes, createdAt: item.createdAt, url: `/api/clinical-visits/${params.visitId}/attachments/${item.id}/file` } }, { status: 201 });
  } catch (error) {
    return historyFail(error, "No se pudo adjuntar el archivo.");
  }
}

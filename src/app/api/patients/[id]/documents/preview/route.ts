import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { variableLabel } from "@/lib/documents/documentTemplate";
import { PatientDocumentsService, isClinicalType } from "@/server/documents/PatientDocumentsService";
import { documentFail, documentInputSchema, documentSession, pdfResponse, unlockIfClinical } from "@/server/documents/documentsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PA07 · Vista previa del documento (PDF marcado como borrador; no se guarda). Los datos que faltan van en la
 * cabecera `X-Missing-Fields` (lista JSON codificada) para avisarlos antes de emitir.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { session, actor, needsReason } = await documentSession("edit", params.id);
    const body = documentInputSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const t = await prisma.formTemplate.findFirst({ where: { id: body.data.templateId, clinicId: session.clinicId }, select: { templateType: true } });
    if (!t) return NextResponse.json({ ok: false, error: "Plantilla no encontrada." }, { status: 404 });
    await unlockIfClinical({ session, needsReason }, isClinicalType(t.templateType));
    const { pdf, missing } = await PatientDocumentsService.preview({ clinicId: session.clinicId, patientId: params.id, actor, ...body.data });
    return pdfResponse(pdf, "vista-previa", { "X-Missing-Fields": encodeURIComponent(JSON.stringify(missing.map(variableLabel))) });
  } catch (error) {
    return documentFail(error, "No se pudo generar la vista previa.");
  }
}

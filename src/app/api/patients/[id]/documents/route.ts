import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { PatientDocumentsService, isClinicalType } from "@/server/documents/PatientDocumentsService";
import { documentFail, documentInputSchema, documentSession, unlockIfClinical } from "@/server/documents/documentsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA07 · Documentos emitidos del paciente y plantillas con las que se pueden emitir. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { session, actor } = await documentSession("view", params.id);
    const patient = await prisma.patient.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    const [items, templates] = await Promise.all([PatientDocumentsService.list(session.clinicId, patient.id, actor), PatientDocumentsService.templates(session.clinicId, actor)]);
    return NextResponse.json({ ok: true, items, templates });
  } catch (error) {
    return documentFail(error, "No se pudieron cargar los documentos.");
  }
}

/** Emite el documento: genera el PDF y lo guarda en privado en Documentos. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { session, actor, needsReason } = await documentSession("edit", params.id);
    const body = documentInputSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const t = await prisma.formTemplate.findFirst({ where: { id: body.data.templateId, clinicId: session.clinicId }, select: { templateType: true } });
    if (!t) return NextResponse.json({ ok: false, error: "Plantilla no encontrada." }, { status: 404 });
    const clinical = isClinicalType(t.templateType);
    await unlockIfClinical({ session, needsReason }, clinical);
    const doc = await PatientDocumentsService.create({ clinicId: session.clinicId, patientId: params.id, actor, ...body.data });
    if (clinical) await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: params.id, userId: session.userId, action: "EDIT", resource: "patient_document", resourceId: doc.id, req });
    return NextResponse.json({ ok: true, item: doc });
  } catch (error) {
    return documentFail(error, "No se pudo emitir el documento.");
  }
}

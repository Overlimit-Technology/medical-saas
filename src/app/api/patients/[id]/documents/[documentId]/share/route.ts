import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { documentFail, documentSession, unlockIfClinical } from "@/server/documents/documentsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ via: z.enum(["email", "portal"]), remove: z.boolean().optional() });

/** PA07 · Envía el documento por correo al paciente o lo publica (o quita) en su portal. */
export async function POST(
  req: Request,
  props: { params: Promise<{ id: string; documentId: string }> }
) {
  const params = await props.params;
  try {
    const { session, actor, needsReason } = await documentSession("edit", params.id);
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const meta = await prisma.patientDocument.findFirst({ where: { id: params.documentId, clinicId: session.clinicId, patientId: params.id, deletedAt: null }, select: { clinical: true } });
    if (!meta) return NextResponse.json({ ok: false, error: "Documento no encontrado." }, { status: 404 });
    await unlockIfClinical({ session, needsReason }, meta.clinical);
    const input = { clinicId: session.clinicId, patientId: params.id, id: params.documentId, actor };
    if (body.data.via === "portal" && body.data.remove) {
      await PatientDocumentsService.unpublish(input);
      return NextResponse.json({ ok: true });
    }
    const result = await PatientDocumentsService.share({ ...input, via: body.data.via });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return documentFail(error, "No se pudo enviar el documento.");
  }
}

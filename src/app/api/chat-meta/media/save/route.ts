import { NextResponse } from "next/server";
import { z } from "zod";
import { canSeeClinical } from "@/lib/navigation";
import { canPerform } from "@/lib/permissions";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { MediaError } from "@/server/chat-meta/metaMedia";
import { saveAttachmentToRecord } from "@/server/chat-meta/saveAttachmentToRecord";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ messageId: z.string().min(1).max(64), index: z.number().int().min(0).max(10) });

/** 2.1 (b) · «Guardar en ficha»: copia un adjunto recibido a los documentos privados del paciente vinculado. */
export async function POST(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    // Además de la bandeja, hay que poder agregar documentos al paciente.
    if (!canSeeClinical(session) && !canPerform(session, "PATIENTS", "edit")) {
      return NextResponse.json({ ok: false, code: "FORBIDDEN", error: "No tienes permiso para agregar documentos a la ficha del paciente." }, { status: 403 });
    }
    const body = bodySchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, code: "VALIDATION", error: "Adjunto no válido." }, { status: 400 });
    const item = await saveAttachmentToRecord({ clinicId: session.clinicId, userId: session.userId, role: session.role, ...body.data });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: 507 });
    if (error instanceof MediaError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return errorResponse(error, "No se pudo guardar el archivo en la ficha.", { exposeMessage: true });
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { MAX_TAGS, MAX_TAG_LENGTH } from "@/domain/messaging/inboxRules";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// Mensajes de la conversacion (la marca como leida).
export async function GET(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const data = await MetaChatService.listMessages(session.clinicId, session.userId, params.id);
    return NextResponse.json({ ok: true, conversation: data.conversation, items: data.items });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar los mensajes.", { exposeMessage: true });
  }
}

const noteSchema = z.object({ text: z.string().trim().min(1).max(2000) });

export async function POST(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = noteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Escribe una nota de hasta 2.000 caracteres." }, { status: 400 });
    }
    await MetaChatService.addInternalNote(session.clinicId, session.userId, params.id, parsed.data.text);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo guardar la nota.");
  }
}

const patchSchema = z
  .object({
    status: z.enum(["OPEN", "PENDING", "RESOLVED"]).optional(),
    assignedToUserId: z.string().min(1).max(64).nullable().optional(),
    tags: z.array(z.string().max(MAX_TAG_LENGTH * 2)).max(MAX_TAGS * 2).optional(),
    starred: z.boolean().optional(),
    folder: z.enum(["inbox", "archive", "spam"]).optional(),
    snoozedUntil: z.string().datetime().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Nada que cambiar.");

// Estado (Abierta/Pendiente/Resuelta), asignacion y etiquetas. Deja mensajes de sistema.
export async function PATCH(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, code: "VALIDATION", error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    }
    const conversation = await MetaChatService.updateConversation({
      clinicId: session.clinicId,
      userId: session.userId,
      conversationId: params.id,
      status: parsed.data.status,
      assignedToUserId: parsed.data.assignedToUserId,
      tags: parsed.data.tags,
      starred: parsed.data.starred,
      folder: parsed.data.folder,
      snoozedUntil: parsed.data.snoozedUntil,
    });
    return NextResponse.json({ ok: true, conversation });
  } catch (error) {
    return errorResponse(error, "No se pudo actualizar la conversación.", { exposeMessage: true });
  }
}

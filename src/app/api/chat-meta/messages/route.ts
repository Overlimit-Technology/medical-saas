import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

const sendMetaMessageSchema = z.object({
  conversationId: z.string().min(1),
  text: z.string().min(1).max(4096),
  clientMessageId: z.string().min(8).max(64).optional(),
});

// Compatibilidad: mensajes de una conversacion (la ruta nueva es /api/chat-meta/conversations/[id]).
export async function GET(req: NextRequest) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim() ?? "";
    const data = await MetaChatService.listMessages(session.clinicId, session.userId, conversationId);
    return NextResponse.json({ ok: true, currentUserId: session.userId, conversation: data.conversation, items: data.items });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar los mensajes.", { exposeMessage: true });
  }
}

// Envia texto libre (solo dentro de la ventana de 24 h). Idempotente por clientMessageId.
export async function POST(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = sendMetaMessageSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, code: "VALIDATION", error: "Datos inválidos." }, { status: 400 });
    }
    const item = await MetaChatService.sendMessage({
      clinicId: session.clinicId,
      userId: session.userId,
      conversationId: parsed.data.conversationId,
      text: parsed.data.text,
      clientMessageId: parsed.data.clientMessageId,
    });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo enviar el mensaje.", { exposeMessage: true });
  }
}

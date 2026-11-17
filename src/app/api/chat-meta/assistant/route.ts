import { NextResponse } from "next/server";
import { z } from "zod";
import { askAssistant } from "@/server/chat-meta/assistant/assistantService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ question: z.string().max(2000) });

// "Preguntar a la IA" sobre los chats de la sede. Solo ADMIN o permiso CHAT_META (los mismos que ven la
// bandeja) y solo con conversaciones de la sede de la sesion. La pregunta no se guarda.
export async function POST(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, code: "VALIDATION", error: "Escribe una pregunta." }, { status: 400 });
    const answer = await askAssistant({ clinicId: session.clinicId, userId: session.userId, question: parsed.data.question });
    return NextResponse.json({ ok: true, answer });
  } catch (error) {
    return errorResponse(error, "La IA no pudo responder.", { exposeMessage: true });
  }
}

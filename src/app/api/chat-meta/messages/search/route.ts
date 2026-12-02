import { NextResponse } from "next/server";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

/** GET ?q= -> conversaciones con un mensaje reciente que contiene el texto (D-183). */
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
    return NextResponse.json({ ok: true, items: await MetaChatService.searchMessages(session.clinicId, session.userId, q) });
  } catch (error) {
    return errorResponse(error, "No se pudo buscar en los mensajes.", { exposeMessage: true });
  }
}

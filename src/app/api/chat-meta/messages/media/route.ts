import { NextResponse } from "next/server";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { appAttachmentCapBytes } from "@/server/chat-meta/inboxRules";

export const dynamic = "force-dynamic";

// Envia una foto, audio o documento (multipart: conversationId, file, caption?, clientMessageId?).
// El servidor valida tipo, tamano por canal y la firma del archivo; en modo prototipo el envio es simulado.
export async function POST(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > appAttachmentCapBytes() + 64 * 1024) {
      return NextResponse.json({ ok: false, code: "TOO_LARGE", error: "El archivo es demasiado grande." }, { status: 413 });
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const conversationId = form?.get("conversationId");
    if (!form || !(file instanceof File) || typeof conversationId !== "string" || !conversationId) {
      return NextResponse.json({ ok: false, code: "VALIDATION", error: "Falta el archivo o la conversación." }, { status: 400 });
    }
    const caption = form.get("caption");
    const clientMessageId = form.get("clientMessageId");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const item = await MetaChatService.sendMedia({
      clinicId: session.clinicId,
      userId: session.userId,
      conversationId,
      file: { bytes, mimeType: file.type || "application/octet-stream", filename: file.name || "archivo" },
      caption: typeof caption === "string" ? caption : null,
      clientMessageId: typeof clientMessageId === "string" && clientMessageId.length >= 8 && clientMessageId.length <= 64 ? clientMessageId : null,
    });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo enviar el archivo.", { exposeMessage: true });
  }
}

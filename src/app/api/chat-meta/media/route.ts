import { NextResponse } from "next/server";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { findSendingConnection, readConnectionToken } from "@/server/chat-meta/metaConnections";
import { MediaError, downloadWhatsAppMedia } from "@/server/chat-meta/metaMedia";
import { isRateLimited } from "@/server/chat-meta/webhookGuards";

export const dynamic = "force-dynamic";

function safeFileName(name: string | null, fallback: string) {
  const cleaned = (name ?? "").replace(/[^\w.\- ]+/g, "_").slice(0, 120).trim();
  return cleaned || fallback;
}

// Entrega un adjunto recibido por WhatsApp. Se descarga de Meta en el momento con el token de la sede:
// no se guarda el archivo ni se registra su contenido. Solo ADMIN o CHAT_META, y solo mensajes de la sede.
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    if (isRateLimited(`media:${session.clinicId}:${session.userId}`, 120)) {
      return NextResponse.json({ ok: false, error: "Demasiadas descargas seguidas. Espera un momento." }, { status: 429 });
    }
    const params = new URL(req.url).searchParams;
    const index = Number(params.get("index") ?? "0");
    if (!Number.isInteger(index) || index < 0 || index > 10) {
      return NextResponse.json({ ok: false, error: "Adjunto no valido." }, { status: 400 });
    }

    const found = await MetaChatService.findAttachment(session.clinicId, session.userId, params.get("messageId") ?? "", index);
    if (found.channel !== "WHATSAPP") throw new MediaError("Solo se pueden abrir adjuntos de WhatsApp.", 400);
    const connection = await findSendingConnection(session.clinicId, found.channel, found.metaThreadId);
    if (!connection) throw new MediaError("WhatsApp no esta conectado.", 409);
    const token = readConnectionToken(connection);
    if (!token.ok) throw new MediaError(token.reason, 409);

    const media = await downloadWhatsAppMedia(found.attachment.mediaId as string, token.token);
    const name = safeFileName(found.attachment.name, "adjunto");
    return new NextResponse(new Uint8Array(media.data), {
      status: 200,
      headers: {
        "Content-Type": media.mimeType,
        "Content-Length": String(media.data.length),
        "Content-Disposition": `${media.inline ? "inline" : "attachment"}; filename="${name}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof MediaError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return errorResponse(error, "No se pudo abrir el adjunto.", { exposeMessage: true });
  }
}

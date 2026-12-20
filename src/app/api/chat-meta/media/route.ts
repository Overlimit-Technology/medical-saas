import { NextResponse } from "next/server";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { MediaError } from "@/server/chat-meta/metaMedia";
import { downloadInboxAttachment } from "@/server/chat-meta/attachmentDownload";
import { isRateLimited } from "@/server/chat-meta/webhookGuards";

export const dynamic = "force-dynamic";

function safeFileName(name: string | null, fallback: string) {
  const cleaned = (name ?? "").replace(/[^\w.\- ]+/g, "_").slice(0, 120).trim();
  return cleaned || fallback;
}

// Entrega un adjunto de la bandeja. Se descarga de Meta en el momento (WhatsApp: con el token de la sede;
// Messenger/Instagram: URL temporal del CDN de Meta). No se guarda el archivo ni se registra su contenido.
// En modo prototipo entrega el archivo de ejemplo. Solo ADMIN o CHAT_META, y solo mensajes de la sede.
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    if (isRateLimited(`media:${session.clinicId}:${session.userId}`, 120)) {
      return NextResponse.json({ ok: false, error: "Demasiadas descargas seguidas. Espera un momento." }, { status: 429 });
    }
    const params = new URL(req.url).searchParams;
    const index = Number(params.get("index") ?? "0");
    if (!Number.isInteger(index) || index < 0 || index > 10) {
      return NextResponse.json({ ok: false, error: "Adjunto no válido." }, { status: 400 });
    }

    const { found, media } = await downloadInboxAttachment(session.clinicId, session.userId, params.get("messageId") ?? "", index);

    const name = safeFileName(found.attachment.name, "adjunto");
    return new NextResponse(new Uint8Array(media.data), {
      status: 200,
      headers: {
        "Content-Type": media.mimeType,
        "Content-Length": String(media.data.length),
        "Content-Disposition": `${media.inline ? "inline" : "attachment"}; filename="${name}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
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

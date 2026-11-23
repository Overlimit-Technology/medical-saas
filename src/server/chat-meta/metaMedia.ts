import { getGraphUrl } from "./metaEnv";
import { MetaGraphError, graphRequest } from "./metaGraph";

// Descarga de medios de WhatsApp (imagen, audio, documento) bajo demanda y con el token de la sede.
// Flujo de Meta: GET /{MEDIA_ID} devuelve {url, mime_type, file_size}; la url (vence en ~5 min) se descarga
// con el mismo token en el encabezado Authorization. Nada se guarda en disco ni se registra en logs.
// Detalle del flujo segun la documentacion de Meta (no esta en el informe 05).

export class MediaError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "MediaError";
  }
}

// Tipos permitidos (lo demas, por ejemplo ejecutables o HTML, se rechaza).
export const ALLOWED_MEDIA_TYPES: Record<string, { inline: boolean }> = {
  "image/jpeg": { inline: true },
  "image/png": { inline: true },
  "image/webp": { inline: true },
  "image/gif": { inline: true },
  "audio/wav": { inline: true },
  "audio/ogg": { inline: true },
  "audio/mpeg": { inline: true },
  "audio/mp4": { inline: true },
  "audio/aac": { inline: true },
  "audio/amr": { inline: true },
  "video/mp4": { inline: false },
  "video/3gpp": { inline: false },
  "application/pdf": { inline: true },
  "text/plain": { inline: false },
  "application/msword": { inline: false },
  "application/vnd.ms-excel": { inline: false },
  "application/vnd.ms-powerpoint": { inline: false },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { inline: false },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { inline: false },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { inline: false },
};

export function maxMediaBytes() {
  const mb = Number(process.env.META_MEDIA_MAX_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : 16) * 1024 * 1024;
}

// "audio/ogg; codecs=opus" -> "audio/ogg"
export function baseMimeType(value: string | null | undefined) {
  return (value ?? "").split(";")[0].trim().toLowerCase();
}

// Solo se descarga desde hosts de Meta (evita que una respuesta manipulada use al servidor para pedir otras URLs).
export function isTrustedMediaUrl(raw: string) {
  try {
    const url = new URL(raw);
    const graph = new URL(getGraphUrl());
    if (url.origin === graph.origin && graph.hostname !== "graph.facebook.com") return true; // Graph falso de pruebas
    return (
      url.protocol === "https:" &&
      [".fbsbx.com", ".facebook.com", ".fbcdn.net", ".whatsapp.net", ".cdninstagram.com"].some((suffix) => url.hostname.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

export type DownloadedMedia = { data: Buffer; mimeType: string; inline: boolean };

export async function downloadWhatsAppMedia(mediaId: string, token: string): Promise<DownloadedMedia> {
  if (!/^\d{1,32}$/.test(mediaId)) throw new MediaError("Adjunto no valido.", 400);
  const limit = maxMediaBytes();

  let info: { url?: string; mime_type?: string; file_size?: number };
  try {
    info = await graphRequest(mediaId, { token });
  } catch (error) {
    if (error instanceof MetaGraphError) throw new MediaError(error.message, error.retryable ? 502 : 404);
    throw error;
  }

  const mimeType = baseMimeType(info.mime_type);
  const rule = ALLOWED_MEDIA_TYPES[mimeType];
  if (!rule) throw new MediaError("Este tipo de archivo no se puede abrir desde la bandeja.", 415);
  if (typeof info.file_size === "number" && info.file_size > limit) {
    throw new MediaError(`El archivo supera el maximo permitido de ${Math.floor(limit / 1024 / 1024)} MB.`, 413);
  }
  if (!info.url || !isTrustedMediaUrl(info.url)) throw new MediaError("Meta devolvio una direccion de descarga no valida.", 502);

  const downloaded = await fetchLimited(info.url, token, limit);
  return { data: downloaded.data, mimeType, inline: rule.inline };
}

// Messenger e Instagram: el webhook trae una URL temporal del CDN de Meta. Se descarga sin enviar el
// token (no hace falta) y solo desde hosts de Meta; el tipo sale de la respuesta y se valida igual.
export async function downloadMessagingMedia(rawUrl: string): Promise<DownloadedMedia> {
  if (!isTrustedMediaUrl(rawUrl)) throw new MediaError("El adjunto no viene de un servidor de Meta.", 400);
  const downloaded = await fetchLimited(rawUrl, null, maxMediaBytes());
  const mimeType = baseMimeType(downloaded.contentType);
  const rule = ALLOWED_MEDIA_TYPES[mimeType];
  if (!rule) throw new MediaError("Este tipo de archivo no se puede abrir desde la bandeja.", 415);
  return { data: downloaded.data, mimeType, inline: rule.inline };
}

async function fetchLimited(url: string, token: string | null, limit: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal, cache: "no-store", redirect: "error" });
    if (!res.ok || !res.body) throw new MediaError("Meta no entrego el archivo. Puede haber expirado.", 502);
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > limit) throw new MediaError("El archivo supera el maximo permitido.", 413);

    // Se lee por partes y se corta al pasar el tope, sin confiar en los encabezados.
    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new MediaError("El archivo supera el maximo permitido.", 413);
      }
      chunks.push(Buffer.from(value));
    }
    return { data: Buffer.concat(chunks), contentType: res.headers.get("content-type") };
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError("No se pudo descargar el archivo desde Meta.", 502);
  } finally {
    clearTimeout(timeout);
  }
}

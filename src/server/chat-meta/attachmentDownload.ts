import { MetaChatService } from "./MetaChatService";
import { findSendingConnection, readConnectionToken } from "./metaConnections";
import { MediaError, downloadMessagingMedia, downloadWhatsAppMedia, type DownloadedMedia } from "./metaMedia";

/**
 * Descarga un adjunto de la bandeja en el momento (WhatsApp: con el token de la sede; Messenger e Instagram: URL
 * temporal del CDN de Meta; prototipo: el archivo de ejemplo). Lo usan «Ver archivo» y «Guardar en ficha».
 */
export async function downloadInboxAttachment(clinicId: string, userId: string, messageId: string, index: number) {
  const found = await MetaChatService.findAttachment(clinicId, userId, messageId, index);
  let media: DownloadedMedia;
  if (found.store === "demo") {
    const { demoAsset } = await import("./demo/demoData");
    const asset = found.attachment.demoAsset ? demoAsset(clinicId, found.attachment.demoAsset) : null;
    if (!asset) throw new MediaError("Adjunto no encontrado.", 404);
    media = { data: Buffer.from(asset.bytes), mimeType: asset.mimeType, inline: true };
  } else if (found.attachment.mediaId && found.channel === "WHATSAPP") {
    const connection = await findSendingConnection(clinicId, found.channel, found.metaThreadId);
    if (!connection) throw new MediaError("WhatsApp no está conectado.", 409);
    const token = readConnectionToken(connection);
    if (!token.ok) throw new MediaError(token.reason, 409);
    media = await downloadWhatsAppMedia(found.attachment.mediaId, token.token);
  } else if (found.attachment.url) {
    media = await downloadMessagingMedia(found.attachment.url);
  } else {
    throw new MediaError("Este adjunto no se puede volver a abrir desde la bandeja.", 404);
  }
  return { found, media };
}

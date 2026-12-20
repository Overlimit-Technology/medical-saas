/**
 * 2.1 (b) · «Guardar en ficha»: qué adjuntos de la bandeja se pueden copiar a los documentos del paciente.
 * Puro, sin base de datos.
 */
const ALLOWED: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "video/mp4": "mp4",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

/** Tipo y extensión con que se guarda; `null` si no se acepta (p. ej. ejecutables o tipos desconocidos). */
export function recordFileType(mimeType: string | null | undefined): { mime: string; ext: string } | null {
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  return ALLOWED[mime] ? { mime, ext: ALLOWED[mime] } : null;
}

const CHANNEL: Record<string, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", MESSENGER: "Messenger", WEB: "chat del sitio" };

/** «Foto recibida por WhatsApp · 20-12-2026» o «receta.pdf · recibido por WhatsApp · 20-12-2026». */
export function attachmentTitle(input: { channel: string; name: string | null; type: string; receivedAt: Date }): string {
  const day = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric" }).format(input.receivedAt);
  const via = CHANNEL[input.channel] ?? "la bandeja";
  const kind = input.type === "image" ? "Foto" : input.type === "audio" ? "Audio" : input.type === "video" ? "Video" : "Documento";
  const name = (input.name ?? "").trim();
  return (name ? `${name} · recibido por ${via} · ${day}` : `${kind} recibido por ${via} · ${day}`).slice(0, 160);
}

export const NOT_LINKED_MESSAGE = "Vincula la conversación a un paciente antes de guardar el archivo en su ficha.";

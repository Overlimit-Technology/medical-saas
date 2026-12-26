// Reglas de negocio puras de la bandeja (sin red ni base de datos). Las usan el servidor y las pruebas;
// la interfaz tiene su propia copia de las etiquetas en src/domain/messaging/entities.ts.

// WEB: chat del sitio de la clínica. No pasa por Meta: el mensaje queda en la bandeja y el visitante lo lee
// desde el botón del sitio, por eso no tiene ventana de 24 horas ni plantillas.
export type InboxChannel = "WHATSAPP" | "INSTAGRAM" | "MESSENGER" | "WEB";

export function isMetaChannel(channel: InboxChannel): channel is "WHATSAPP" | "INSTAGRAM" | "MESSENGER" {
  return channel !== "WEB";
}
export type InboxStatus = "OPEN" | "PENDING" | "RESOLVED";
export type InboxTab = "mine" | "unassigned" | "all";

// Meta solo permite texto libre dentro de las 24 horas siguientes al ultimo mensaje del contacto
// (WhatsApp: ventana de atencion; Messenger e Instagram: ventana estandar de mensajeria).
export const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const CHANNEL_LABELS: Record<InboxChannel, string> = {
  WHATSAPP: "WhatsApp",
  INSTAGRAM: "Instagram",
  MESSENGER: "Facebook Messenger",
  WEB: "Chat del sitio web",
};

export const STATUS_LABELS: Record<InboxStatus, string> = {
  OPEN: "Abierta",
  PENDING: "Pendiente",
  RESOLVED: "Resuelta",
};

export const INBOX_STATUSES: InboxStatus[] = ["OPEN", "PENDING", "RESOLVED"];

export function isInboxStatus(value: unknown): value is InboxStatus {
  return typeof value === "string" && (INBOX_STATUSES as string[]).includes(value);
}

// ---------- Ventana de 24 h ----------

export type WindowInfo = {
  open: boolean;
  expiresAt: Date | null;
  remainingMs: number;
};

export function windowInfo(lastInboundAt: Date | null | undefined, now: Date = new Date()): WindowInfo {
  if (!lastInboundAt) return { open: false, expiresAt: null, remainingMs: 0 };
  const expiresAt = new Date(lastInboundAt.getTime() + CUSTOMER_SERVICE_WINDOW_MS);
  const remainingMs = Math.max(0, expiresAt.getTime() - now.getTime());
  return { open: remainingMs > 0, expiresAt, remainingMs };
}

// "23 h 46 min", "5 min", "menos de 1 min"
export function formatRemaining(ms: number) {
  if (ms <= 0) return "0 min";
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) return "menos de 1 min";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

export function windowClosedMessage(channel: InboxChannel) {
  return channel === "WHATSAPP"
    ? "Pasaron más de 24 horas desde su último mensaje. WhatsApp solo deja retomar la conversación con un mensaje aprobado."
    : `Pasaron más de 24 horas desde el último mensaje del contacto. ${CHANNEL_LABELS[channel]} solo permite responder dentro de ese plazo.`;
}

// ---------- Pestanas Mias / Sin asignar / Todas ----------

export type TabSubject = { assignedToUserId: string | null };

export function matchesTab(conversation: TabSubject, tab: InboxTab, userId: string) {
  if (tab === "mine") return conversation.assignedToUserId === userId;
  if (tab === "unassigned") return !conversation.assignedToUserId;
  return true;
}

export function tabCounts(conversations: TabSubject[], userId: string): Record<InboxTab, number> {
  return {
    mine: conversations.filter((item) => matchesTab(item, "mine", userId)).length,
    unassigned: conversations.filter((item) => matchesTab(item, "unassigned", userId)).length,
    all: conversations.length,
  };
}

// ---------- Estados y asignacion ----------

// Un mensaje nuevo del contacto reabre una conversacion resuelta; Pendiente se mantiene
// (la clinica sigue debiendo algo y lo vera arriba por fecha y no leidos).
export function statusAfterInbound(current: InboxStatus): InboxStatus {
  return current === "RESOLVED" ? "OPEN" : current;
}

export function statusChangeText(actor: string, status: InboxStatus) {
  return `${actor} marcó la conversación como ${STATUS_LABELS[status]}`;
}

export function assignmentText(actor: string, assignee: string | null, isSelf: boolean) {
  if (!assignee) return `${actor} quitó la asignación`;
  if (isSelf) return `${actor} tomó la conversación`;
  return `${actor} asignó la conversación a ${assignee}`;
}

export const REOPENED_TEXT = "La conversación se reabrió porque el contacto escribió de nuevo";

// Esperando respuesta: el ultimo mensaje es del contacto y la conversacion no esta resuelta.
export function isWaitingReply(input: { status: InboxStatus; lastDirection?: string | null }) {
  return input.status !== "RESOLVED" && input.lastDirection === "INBOUND";
}

// ---------- Etiquetas ----------

export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 32;

export function normalizeTags(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const tag = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH);
    const key = tag.toLocaleLowerCase("es-CL");
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// ---------- Adjuntos salientes: tipos y tamanos por canal ----------

export type OutboundKind = "image" | "audio" | "document";

type AttachmentRule = { kind: OutboundKind; mimeTypes: string[]; maxMb: number };

const OFFICE = [
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

// Limites publicados por Meta para cada canal (WhatsApp Cloud API, Messenger Send API, Instagram Messaging).
// Instagram no admite documentos en mensajes directos.
export const OUTBOUND_ATTACHMENT_RULES: Record<InboxChannel, AttachmentRule[]> = {
  WHATSAPP: [
    { kind: "image", mimeTypes: ["image/jpeg", "image/png"], maxMb: 5 },
    { kind: "audio", mimeTypes: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"], maxMb: 16 },
    { kind: "document", mimeTypes: ["application/pdf", "text/plain", ...OFFICE], maxMb: 100 },
  ],
  MESSENGER: [
    { kind: "image", mimeTypes: ["image/jpeg", "image/png", "image/gif"], maxMb: 25 },
    { kind: "audio", mimeTypes: ["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav"], maxMb: 25 },
    { kind: "document", mimeTypes: ["application/pdf", ...OFFICE], maxMb: 25 },
  ],
  INSTAGRAM: [
    { kind: "image", mimeTypes: ["image/jpeg", "image/png"], maxMb: 8 },
    { kind: "audio", mimeTypes: ["audio/aac", "audio/mp4", "audio/wav", "audio/mpeg"], maxMb: 25 },
  ],
  // El chat del sitio es solo texto: los archivos del visitante no se reciben por un canal sin verificar.
  WEB: [],
};

// Tope propio del servidor (Vercel corta los cuerpos de mas de 4,5 MB). Configurable.
export function appAttachmentCapBytes() {
  const mb = Number(process.env.CRM_ATTACHMENT_MAX_MB);
  return Math.floor((Number.isFinite(mb) && mb > 0 ? mb : 4) * 1024 * 1024);
}

export type AttachmentCheck =
  | { ok: true; kind: OutboundKind; limitBytes: number }
  | { ok: false; message: string };

export function baseMime(value: string | null | undefined) {
  return (value ?? "").split(";")[0].trim().toLowerCase();
}

export function validateOutboundAttachment(
  channel: InboxChannel,
  mimeType: string,
  sizeBytes: number,
  appCapBytes: number = appAttachmentCapBytes()
): AttachmentCheck {
  const mime = baseMime(mimeType);
  const rule = OUTBOUND_ATTACHMENT_RULES[channel].find((item) => item.mimeTypes.includes(mime));
  if (!rule) {
    const kinds = Array.from(new Set(OUTBOUND_ATTACHMENT_RULES[channel].map((item) => KIND_LABELS[item.kind])));
    return { ok: false, message: `${CHANNEL_LABELS[channel]} no acepta este tipo de archivo. Puedes enviar: ${kinds.join(", ")}.` };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return { ok: false, message: "El archivo está vacío." };
  const limitBytes = Math.min(rule.maxMb * 1024 * 1024, appCapBytes);
  if (sizeBytes > limitBytes) {
    return { ok: false, message: `El archivo supera el máximo de ${formatMb(limitBytes)} para ${KIND_LABELS[rule.kind].toLowerCase()} en ${CHANNEL_LABELS[channel]}.` };
  }
  return { ok: true, kind: rule.kind, limitBytes };
}

const KIND_LABELS: Record<OutboundKind, string> = { image: "Fotos", audio: "Audios", document: "Documentos" };

function formatMb(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`.replace(".", ",");
}

// Firma minima del contenido para no confiar solo en el tipo declarado por el navegador.
export function sniffMatchesMime(bytes: Uint8Array, mimeType: string) {
  const mime = baseMime(mimeType);
  const head = (n: number) => Array.from(bytes.slice(0, n));
  const startsWith = (sig: number[], offset = 0) => sig.every((value, index) => bytes[offset + index] === value);
  if (mime === "image/jpeg") return startsWith([0xff, 0xd8, 0xff]);
  if (mime === "image/png") return startsWith([0x89, 0x50, 0x4e, 0x47]);
  if (mime === "image/gif") return startsWith([0x47, 0x49, 0x46, 0x38]);
  if (mime === "application/pdf") return startsWith([0x25, 0x50, 0x44, 0x46]);
  if (mime === "audio/ogg") return startsWith([0x4f, 0x67, 0x67, 0x53]);
  if (mime === "audio/wav") return startsWith([0x52, 0x49, 0x46, 0x46]);
  if (mime === "audio/mpeg") return startsWith([0x49, 0x44, 0x33]) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (mime === "audio/mp4" || mime === "audio/aac") return startsWith([0x66, 0x74, 0x79, 0x70], 4) || (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0);
  // Formatos sin firma simple (texto, Office antiguo, AMR): se acepta si no parece ejecutable o HTML.
  const text = String.fromCharCode(...head(64)).toLowerCase();
  return !startsWith([0x4d, 0x5a]) && !text.includes("<html") && !text.includes("<script");
}

export function isReplyOverdue(
  conversation: { status: InboxStatus; waitingReply: boolean; lastInboundAt: string | null },
  targetMinutes: number,
  now: number
) {
  if (conversation.status === "RESOLVED" || !conversation.waitingReply || !conversation.lastInboundAt) return false;
  return now - Date.parse(conversation.lastInboundAt) >= targetMinutes * 60_000;
}

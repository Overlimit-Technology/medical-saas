import type { InboxConversation, InboxMessage } from "@/domain/messaging/entities";

// Formatos de fecha y textos de la bandeja (siempre en hora de Chile, es-CL).

const TZ = "America/Santiago";

function dayKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function timeOf(value: string | Date) {
  return new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}

function sameDayOffset(date: Date, now: Date) {
  const a = new Date(`${dayKey(date)}T00:00:00Z`).getTime();
  const b = new Date(`${dayKey(now)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// "10:14", "Ayer", "Dom", "12 nov"
export function listTime(value: string | null, now = new Date()) {
  if (!value) return "";
  const date = new Date(value);
  const diff = sameDayOffset(date, now);
  if (diff <= 0) return timeOf(date);
  if (diff === 1) return "Ayer";
  if (diff < 7) return cap(new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "short" }).format(date).replace(".", ""));
  return new Intl.DateTimeFormat("es-CL", { timeZone: TZ, day: "numeric", month: "short" }).format(date).replace(".", "");
}

// Separador de dia: "Hoy", "Ayer", "Domingo 15 de noviembre"
export function dayLabel(value: string, now = new Date()) {
  const date = new Date(value);
  const diff = sameDayOffset(date, now);
  if (diff <= 0) return "Hoy";
  if (diff === 1) return "Ayer";
  return cap(new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(date));
}

export function dayOf(value: string) {
  return dayKey(new Date(value));
}

// "hoy a las 10:14", "ayer a las 18:42", "el domingo 15 de noviembre a las 16:10"
export function sinceLabel(value: string | null, now = new Date()) {
  if (!value) return "hace tiempo";
  const date = new Date(value);
  const diff = sameDayOffset(date, now);
  if (diff <= 0) return `hoy a las ${timeOf(date)}`;
  if (diff === 1) return `ayer a las ${timeOf(date)}`;
  return `el ${new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(date)} a las ${timeOf(date)}`;
}

export function agoLabel(value: string | null, now = Date.now()) {
  if (!value) return null;
  const minutes = Math.max(0, Math.round((now - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "hace menos de 1 min";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} días`;
}

export function initials(name: string) {
  const clean = name.replace(/^@/, "").replace(/^(dra?\.|dr\.)\s*/i, "");
  return (
    clean
      .split(/[\s._]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export function firstName(name: string) {
  return name.replace(/^@/, "").split(/\s+/)[0] ?? name;
}

export function handleOf(conversation: InboxConversation) {
  if (conversation.channel === "WHATSAPP") return conversation.contact.phone ?? `+${conversation.contact.externalUserId}`;
  if (conversation.channel === "INSTAGRAM") return conversation.contact.username ? `@${conversation.contact.username}` : conversation.contact.displayName;
  // Chat del sitio: el visitante deja correo o teléfono (en username y phone).
  if (conversation.channel === "WEB") return conversation.contact.username ?? conversation.contact.phone ?? conversation.contact.displayName;
  return `${conversation.contact.displayName} (Messenger)`;
}

const LABEL_PREFIX = /^\[(Imagen|Audio|Video|Documento|Sticker|Archivo|Adjunto)\]\s*/i;

// Texto visible de un mensaje con adjunto: sin la etiqueta "[Imagen]" que guarda el webhook.
export function bodyText(message: InboxMessage) {
  if (message.attachments.length === 0) return message.text;
  const first = message.attachments[0];
  const stripped = message.text.replace(LABEL_PREFIX, "");
  return first?.name && stripped.trim() === first.name ? "" : stripped;
}

export function previewOf(conversation: InboxConversation) {
  const text = conversation.lastMessageText ?? "";
  const pre = conversation.lastDirection === "OUTBOUND" ? "Tú: " : "";
  if (/^\[Imagen\]/i.test(text)) return `${pre}Foto${text.replace(/^\[Imagen\]/i, "").trim() ? ` · ${text.replace(/^\[Imagen\]\s*/i, "")}` : ""}`;
  if (/^\[Audio\]/i.test(text)) return `${pre}Mensaje de voz`;
  if (/^\[Documento\]/i.test(text)) return `${pre}Documento: ${text.replace(/^\[Documento\]\s*/i, "")}`;
  return `${pre}${text}`;
}

export function formatBytes(bytes: number | null) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function formatDuration(seconds: number | null) {
  if (!seconds) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}

export function mediaUrl(message: InboxMessage, index: number) {
  return `/api/chat-meta/media?messageId=${encodeURIComponent(message.id)}&index=${index}`;
}

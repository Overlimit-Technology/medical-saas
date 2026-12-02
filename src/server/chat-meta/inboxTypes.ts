import type { ObjectId } from "mongodb";
import type { InboxChannel, InboxStatus } from "@/domain/messaging/inboxRules";

// Forma de los documentos de la bandeja en MongoDB (colecciones meta_chat_*). El modo prototipo usa
// exactamente la misma forma en su propio almacen.

export type MetaChannel = InboxChannel;
export type MetaConversationStatus = InboxStatus;
// SYSTEM: avisos internos de la bandeja (cambio de estado, asignacion, cita agendada). Nunca salen a Meta.
export type MetaMessageDirection = "INBOUND" | "OUTBOUND" | "SYSTEM";
export type MetaSenderType = "CONTACT" | "USER" | "SYSTEM";
export type MetaMessageStatus = "RECEIVED" | "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";

// Datos de paciente ficticios: solo existen en el modo prototipo (los reales salen de Postgres).
export type DemoPatientProfile = {
  fullName: string;
  email: string;
  age: string;
  insurance: string;
  appointments: Array<{ startAt: string; specialty: string; professional: string; status: string }>;
};

export type MetaConversationDoc = {
  _id?: ObjectId;
  clinicId: string;
  channel: MetaChannel;
  status: MetaConversationStatus;
  contact: {
    externalUserId: string;
    displayName: string;
    phone: string | null;
    username: string | null;
    avatarUrl: string | null;
    notes: string | null;
  };
  assignedToUserId: string | null;
  assignedToLabel: string | null;
  lastMessageText: string | null;
  lastMessageAt: Date | null;
  unreadCount: number;
  createdAt: Date;
  updatedAt: Date;
  metaThreadId: string | null;
  metaAccountId: string | null;
  // Ultimo mensaje entrante: de aqui sale la ventana de 24 h para responder con texto libre.
  lastInboundAt?: Date | null;
  // Quien escribio al final (para "esperando respuesta").
  lastDirection?: "INBOUND" | "OUTBOUND" | null;
  tags?: string[];
  // Paciente de la sede vinculado al contacto (id de Patient en Postgres; en prototipo, id ficticio).
  patientId?: string | null;
  statusChangedAt?: Date | null;
  demoProfile?: DemoPatientProfile | null;
  // Carpetas de la bandeja (D-183): destacada, archivo o spam.
  starred?: boolean;
  folder?: "inbox" | "archive" | "spam";
  /** Pospuesta hasta esta hora: sale de la bandeja y vuelve sola (null = no pospuesta). */
  snoozedUntil?: Date | null;
};

export type MetaAttachmentDoc = {
  type: string;
  url: string | null;
  mimeType: string | null;
  name: string | null;
  // Id del medio en Meta: el archivo se descarga bajo demanda (/api/chat-meta/media), no se guarda aqui.
  mediaId?: string | null;
  size?: number | null;
  // Duracion de audios (segundos), cuando se conoce.
  durationSec?: number | null;
  // Prototipo: clave del archivo de ejemplo o del archivo subido (en memoria).
  demoAsset?: string | null;
};

export type MetaMessageDoc = {
  _id?: ObjectId;
  conversationId: ObjectId;
  clinicId: string;
  channel: MetaChannel;
  direction: MetaMessageDirection;
  senderType: MetaSenderType;
  senderUserId: string | null;
  senderLabel: string;
  text: string;
  status: MetaMessageStatus;
  errorMessage?: string | null;
  // Clave de idempotencia del envio (la genera la interfaz): un doble clic no duplica el mensaje.
  clientMessageId?: string | null;
  // Plantilla de WhatsApp usada para enviar (fuera de la ventana de 24 h).
  template?: { name: string; language: string } | null;
  externalMessageId: string | null;
  attachments: MetaAttachmentDoc[];
  createdAt: Date;
  rawPayload: Record<string, unknown> | null;
  // Prototipo: momento del envio simulado (los estados avanzan solos a entregado y leido).
  demoSentAt?: Date | null;
};

export type PendingStatusDoc = {
  clinicId: string;
  externalMessageId: string;
  status: MetaMessageStatus;
  errorMessage: string | null;
  createdAt: Date;
};

export type TeamMember = { id: string; name: string; role: string; initials: string };

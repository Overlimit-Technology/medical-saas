import type { InboxChannel, InboxStatus } from "./inboxRules";

// Entidades de la bandeja de mensajeria tal como las entrega la API (/api/chat-meta y /api/meta).

export type { InboxChannel, InboxStatus };

export type InboxConversation = {
  id: string;
  channel: InboxChannel;
  status: InboxStatus;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  lastDirection: "INBOUND" | "OUTBOUND" | null;
  windowExpiresAt: string | null;
  lastInboundAt: string | null;
  waitingReply: boolean;
  assignedToUserId: string | null;
  assignedToLabel: string | null;
  tags: string[];
  patientId: string | null;
  /** Carpetas de la bandeja (D-183). */
  starred?: boolean;
  folder?: "inbox" | "archive" | "spam";
  snoozedUntil?: string | null;
  contact: {
    externalUserId: string;
    displayName: string;
    phone: string | null;
    username: string | null;
    avatarUrl: string | null;
    notes: string | null;
  };
};

export type InboxAttachment = {
  index: number;
  type: string;
  mimeType: string | null;
  name: string | null;
  size: number | null;
  durationSec: number | null;
  viewable: boolean;
};

export type InboxMessage = {
  id: string;
  conversationId: string;
  channel: InboxChannel;
  direction: "INBOUND" | "OUTBOUND" | "SYSTEM";
  senderType: "CONTACT" | "USER" | "SYSTEM";
  senderUserId: string | null;
  senderLabel: string;
  text: string;
  status: "RECEIVED" | "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";
  errorMessage: string | null;
  templateName: string | null;
  attachments: InboxAttachment[];
  createdAt: string;
};

export type TeamMember = { id: string; name: string; role: string; initials: string };

export type InboxTab = "mine" | "unassigned" | "all";

export type CrmMode = { demo: boolean; label: string | null };

export type InboxSnapshot = {
  items: InboxConversation[];
  tabs: Record<InboxTab, number>;
  summary: { total: number; unread: number; waitingReply: number };
  team: TeamMember[];
  currentUserId: string;
  isAdmin: boolean;
  mode: CrmMode;
};

export type ContactCard = {
  linked: boolean;
  patient: { id: string; fullName: string; email: string | null; phone: string | null; age: string | null; insurance: string | null } | null;
  appointments: Array<{ id: string; startAt: string; specialty: string; professional: string; status: string }>;
  recordUrl: string | null;
  canBook: boolean;
  canSearchPatients: boolean;
  demo: boolean;
};

export type PatientHit = { id: string; fullName: string; detail: string };

export type BookingOptions = {
  professionals: Array<{ id: string; label: string }>;
  boxes: Array<{ id: string; label: string }>;
  durations: number[];
  demo: boolean;
};

export type WhatsAppTemplate = {
  id: string | null;
  name: string;
  status: "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED" | "OTHER";
  category: string;
  language: string;
  body: string;
  variableCount: number;
  rejectedReason: string | null;
};

export type AssistantCitation = { conversationId: string; ref: string; contactName: string; channel: InboxChannel; excerpt: string };

export type AssistantAnswer = {
  answer: string;
  citations: AssistantCitation[];
  provider: "simulado" | "gemini";
  model: string;
  simulated: boolean;
};

export type ConnectionStatus = "PENDING" | "CONNECTED" | "DISCONNECTED" | "ERROR";

export type ChannelConnection = {
  id: string;
  channel: InboxChannel;
  status: ConnectionStatus;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  pageId: string | null;
  pageName: string | null;
  instagramAccountId: string | null;
  instagramUsername: string | null;
  webhookSubscribed: boolean;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  tokenProblem: string | null;
  /** 2.1: Meta cortó el acceso (la conexión quedó DISCONNECTED); se muestra «Reconectar» con el motivo. */
  revokedAt?: string | null;
  revokedReason?: string | null;
  /** 2.3: nombre del numero, numero por defecto y cargo mensual aceptado. */
  label?: string | null;
  isDefault?: boolean;
  monthlyFeeClp?: number;
  demoStep?: number;
};

export type FacebookLoginConfig = { appId: string; configId: string; graphApiVersion: string };

export type ConnectionsState = {
  mode: CrmMode;
  configured: boolean;
  missing: Array<{ name: string; purpose: string }>;
  problems: string[];
  embeddedSignup: FacebookLoginConfig | null;
  pagesLogin: FacebookLoginConfig | null;
  pagesLoginMissing: boolean;
  testMode: boolean;
  activity: { templateRecipients24h: number; templateRecipientLimit: number; lastInbound: Partial<Record<InboxChannel, string>> } | null;
  /** 2.3: cargo mensual (CLP sin IVA) por canal en el plan de la sede; 0 = incluido. */
  channelPricing?: Partial<Record<InboxChannel, number>>;
  connections: ChannelConnection[];
};

export const CHANNEL_META: Record<InboxChannel, { label: string; short: string; color: string; handleLabel: string; filterLabel: string }> = {
  WHATSAPP: { label: "WhatsApp", short: "WA", color: "#1a7f45", handleLabel: "Teléfono", filterLabel: "WhatsApp" },
  INSTAGRAM: { label: "Instagram", short: "IG", color: "#b0296f", handleLabel: "Usuario", filterLabel: "Instagram" },
  MESSENGER: { label: "Facebook Messenger", short: "FB", color: "#1559c7", handleLabel: "Perfil", filterLabel: "Facebook" },
  WEB: { label: "Chat del sitio web", short: "WEB", color: "#0f8f9c", handleLabel: "Contacto", filterLabel: "Sitio web" },
};

export const STATUS_META: Record<InboxStatus, { label: string; cls: string }> = {
  OPEN: { label: "Abierta", cls: "st-open" },
  PENDING: { label: "Pendiente", cls: "st-pend" },
  RESOLVED: { label: "Resuelta", cls: "st-res" },
};

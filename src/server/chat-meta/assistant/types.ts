import type { InboxChannel, InboxStatus } from "@/domain/messaging/inboxRules";

// "Preguntar a la IA" sobre los chats de la sede. Proveedor intercambiable:
//  - simulado: determinista, consulta de verdad los datos (busqueda, filtros, resumen simple).
//  - gemini: modelo real (Google Gemini), con contexto acotado y seudonimizado.
// Ver docs/CRM-MENSAJERIA.md (seccion IA) antes de usar Gemini con chats reales de pacientes.

export type AssistantMessage = {
  direction: "INBOUND" | "OUTBOUND" | "SYSTEM";
  text: string;
  at: Date;
  attachment: string | null;
};

export type AssistantConversation = {
  // Referencia corta que se usa para citar (C1, C2...). Es lo unico que identifica al contacto ante Gemini.
  ref: string;
  id: string;
  contactName: string;
  channel: InboxChannel;
  status: InboxStatus;
  assignedTo: string | null;
  unread: number;
  waitingReply: boolean;
  windowOpen: boolean;
  tags: string[];
  lastMessageAt: Date | null;
  messages: AssistantMessage[];
};

export type AssistantContext = {
  now: Date;
  clinicName: string;
  conversations: AssistantConversation[];
};

export type AssistantCitation = {
  conversationId: string;
  ref: string;
  contactName: string;
  channel: InboxChannel;
  excerpt: string;
};

export type AssistantAnswer = {
  answer: string;
  citations: AssistantCitation[];
  provider: "simulado" | "gemini";
  model: string;
  simulated: boolean;
};

/** Quien pregunta: se usa para medir tokens y aplicar la cuota de IA de la sede. */
export type AssistantCallMeta = { clinicId: string; userId: string };

export interface ChatAssistantProvider {
  readonly name: "simulado" | "gemini";
  answer(question: string, context: AssistantContext, meta?: AssistantCallMeta): Promise<AssistantAnswer>;
}

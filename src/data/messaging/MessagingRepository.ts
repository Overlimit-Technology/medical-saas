import type {
  AssistantAnswer,
  BookingOptions,
  ConnectionsState,
  ContactCard,
  InboxChannel,
  InboxConversation,
  InboxMessage,
  InboxSnapshot,
  InboxStatus,
  PatientHit,
  WhatsAppTemplate,
} from "@/domain/messaging/entities";

// Cliente HTTP de la bandeja de mensajeria y de la conexion de canales (/api/chat-meta, /api/meta).

export class MessagingApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(message);
    this.name = "MessagingApiError";
  }
}

type Json = Record<string, unknown> & { ok?: boolean; error?: string; code?: string };

async function request<T extends Json>(url: string, init: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  const res = await fetch(url, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers: { ...(init.body && !isForm ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T;
  if (!res.ok || data.ok === false) {
    throw new MessagingApiError(data.error ?? `Error ${res.status}.`, res.status, data.code ?? null);
  }
  return data;
}

const json = (body: unknown) => JSON.stringify(body);

export class MessagingRepositoryHttp {
  async snapshot(): Promise<InboxSnapshot> {
    const data = await request<Json & InboxSnapshot>("/api/chat-meta/conversations");
    return { items: data.items, tabs: data.tabs, summary: data.summary, team: data.team, currentUserId: data.currentUserId, isAdmin: data.isAdmin, mode: data.mode };
  }

  async messages(conversationId: string) {
    const data = await request<Json & { conversation: InboxConversation; items: InboxMessage[] }>(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}`);
    return { conversation: data.conversation, items: data.items };
  }

  async update(conversationId: string, patch: { status?: InboxStatus; assignedToUserId?: string | null; tags?: string[]; starred?: boolean; folder?: "inbox" | "archive" | "spam"; snoozedUntil?: string | null }) {
    const data = await request<Json & { conversation: InboxConversation }>(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}`, {
      method: "PATCH",
      body: json(patch),
    });
    return data.conversation;
  }

  async sendText(conversationId: string, text: string, clientMessageId: string) {
    const data = await request<Json & { item: InboxMessage }>("/api/chat-meta/messages", { method: "POST", body: json({ conversationId, text, clientMessageId }) });
    return data.item;
  }

  async sendMedia(conversationId: string, file: File, caption: string, clientMessageId: string) {
    const form = new FormData();
    form.set("conversationId", conversationId);
    form.set("file", file);
    if (caption) form.set("caption", caption);
    form.set("clientMessageId", clientMessageId);
    const data = await request<Json & { item: InboxMessage }>("/api/chat-meta/messages/media", { method: "POST", body: form });
    return data.item;
  }

  async templates(fresh = false) {
    const data = await request<Json & { items: WhatsAppTemplate[]; demo?: boolean }>(`/api/chat-meta/templates${fresh ? "?fresh=1" : ""}`);
    return data.items;
  }

  async createTemplate(input: { name: string; category: "UTILITY" | "MARKETING"; language: string; body: string; examples: string[] }) {
    await request("/api/chat-meta/templates", { method: "POST", body: json(input) });
  }

  async sendTemplate(input: { conversationId: string; templateName: string; language: string; params: string[]; clientMessageId: string }) {
    const data = await request<Json & { item: InboxMessage }>("/api/chat-meta/templates/send", { method: "POST", body: json(input) });
    return data.item;
  }

  async contact(conversationId: string) {
    const data = await request<Json & { card: ContactCard }>(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}/contact`);
    return data.card;
  }

  async linkPatient(conversationId: string, patientId: string | null) {
    await request(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}/contact`, { method: "PUT", body: json({ patientId }) });
  }

  async searchPatients(q: string) {
    const data = await request<Json & { items: PatientHit[] }>(`/api/chat-meta/patients?q=${encodeURIComponent(q)}`);
    return data.items;
  }

  async bookingOptions() {
    const data = await request<Json & BookingOptions>("/api/chat-meta/booking-options");
    return { professionals: data.professionals, boxes: data.boxes, durations: data.durations, demo: data.demo };
  }

  async book(conversationId: string, input: { professionalId: string; boxId: string | null; date: string; time: string; durationMin: number }) {
    const data = await request<Json & { label: string }>(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}/appointment`, {
      method: "POST",
      body: json(input),
    });
    return data.label;
  }

  async ask(question: string) {
    const data = await request<Json & { answer: AssistantAnswer }>("/api/chat-meta/assistant", { method: "POST", body: json({ question }) });
    return data.answer;
  }

  async simulateInbound(conversationId: string, text: string) {
    await request(`/api/chat-meta/conversations/${encodeURIComponent(conversationId)}/simulate`, { method: "POST", body: json({ text }) });
  }

  async resetDemo() {
    await request("/api/chat-meta/demo/reset", { method: "POST" });
  }

  // ---------- Canales ----------

  async connections(): Promise<ConnectionsState> {
    return request<Json & ConnectionsState>("/api/meta/connection");
  }

  async completeWhatsApp(input: { code: string; wabaId: string; phoneNumberId: string; businessId: string | null; eventType: string | null }) {
    await request("/api/meta/embedded-signup/complete", { method: "POST", body: json(input) });
  }

  async retryWhatsApp(connectionId: string) {
    await request("/api/meta/embedded-signup/retry", { method: "POST", body: json({ connectionId }) });
  }

  async completePages(channel: "MESSENGER" | "INSTAGRAM", code: string, acceptFee = false) {
    return request<Json & { needsSelection: boolean; pages: Array<{ id: string; name: string; instagramUsername: string | null }>; connection: { id: string } }>(
      "/api/meta/pages/complete",
      { method: "POST", body: json({ channel, code, acceptFee }) }
    );
  }

  /** 2.3: nombre del número o número por defecto de la sede. */
  async setConnectionPreferences(connectionId: string, input: { label?: string | null; isDefault?: true }) {
    await request(`/api/meta/connection/${encodeURIComponent(connectionId)}`, { method: "PATCH", body: json(input) });
  }

  async selectPage(connectionId: string, pageId: string) {
    await request("/api/meta/pages/select", { method: "POST", body: json({ connectionId, pageId }) });
  }

  async disconnect(connectionId: string) {
    const data = await request<Json & { warning?: string | null }>("/api/meta/disconnect", { method: "POST", body: json({ connectionId }) });
    return data.warning ?? null;
  }

  async setDemoChannel(channel: InboxChannel, state: "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR", step?: number) {
    await request("/api/meta/demo", { method: "POST", body: json({ channel, state, step }) });
  }
}

export function newClientMessageId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

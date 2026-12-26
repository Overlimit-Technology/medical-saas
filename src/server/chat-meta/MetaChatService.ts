import { randomBytes } from "node:crypto";
import { QUOTA_REACHED_MESSAGE } from "@/lib/messaging/whatsappQuota";
import { WhatsAppQuota } from "@/server/messaging/whatsappQuota";
import { ObjectId, type Collection } from "mongodb";
import { getChatDb, inboxStoreKind, setChatDbForTests, type ChatDb, type StoreKind } from "./chatStore";
import { getInboxDirectory } from "./inboxDirectory";
import {
  CHANNEL_LABELS,
  CUSTOMER_SERVICE_WINDOW_MS,
  REOPENED_TEXT,
  appAttachmentCapBytes,
  assignmentText,
  baseMime,
  isWaitingReply,
  normalizeTags,
  sniffMatchesMime,
  statusAfterInbound,
  statusChangeText,
  tabCounts,
  validateOutboundAttachment,
  windowClosedMessage,
  windowInfo,
  type InboxStatus,
} from "@/domain/messaging/inboxRules";
import type {
  DemoPatientProfile,
  MetaAttachmentDoc,
  MetaChannel,
  MetaConversationDoc,
  MetaConversationStatus,
  MetaMessageDirection,
  MetaMessageDoc,
  MetaMessageStatus,
  MetaSenderType,
  PendingStatusDoc,
  TeamMember,
} from "./inboxTypes";
import { auditTemplateSend, dailyTemplateRecipientLimit, renderTemplate, sanitizeTemplateParam } from "./metaTemplates";
import { InboxError, getTransport, type MessagingTransport, type SendContext } from "./transport";
import { isRateLimited } from "./webhookGuards";

export type { MetaChannel, MetaConversationStatus, MetaMessageDirection, MetaSenderType, MetaMessageStatus };
export { CUSTOMER_SERVICE_WINDOW_MS };

// Bandeja unificada de WhatsApp, Instagram y Messenger (colecciones meta_chat_* en MongoDB).
// La bandeja lee y escribe en el almacen que indica inboxStoreKind() (real o prototipo); el webhook
// de Meta siempre escribe en el real. Ver docs/CRM-MENSAJERIA.md.

export type MetaConversationListItem = {
  id: string;
  channel: MetaChannel;
  status: MetaConversationStatus;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  lastDirection: "INBOUND" | "OUTBOUND" | null;
  // Fin de la ventana de 24 h (null = sin mensajes entrantes: ya no se puede responder con texto libre).
  windowExpiresAt: string | null;
  lastInboundAt: string | null;
  waitingReply: boolean;
  assignedToUserId: string | null;
  assignedToLabel: string | null;
  tags: string[];
  patientId: string | null;
  starred?: boolean;
  folder?: "inbox" | "archive" | "spam";
  /** Pospuesta hasta (ISO) o null. */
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

export type MetaMessageItem = {
  id: string;
  conversationId: string;
  channel: MetaChannel;
  direction: MetaMessageDirection;
  senderType: MetaSenderType;
  senderUserId: string | null;
  senderLabel: string;
  text: string;
  status: MetaMessageStatus;
  errorMessage: string | null;
  templateName: string | null;
  attachments: Array<{
    index: number;
    type: string;
    mimeType: string | null;
    name: string | null;
    size: number | null;
    durationSec: number | null;
    viewable: boolean;
  }>;
  createdAt: string;
};

// ---------- Acceso a las colecciones ----------

// Compatibilidad con las pruebas existentes: reemplaza el almacen real.
export function setMetaChatDbForTests(db: ChatDb | null) {
  setChatDbForTests("real", db);
  indexPromises.real = undefined;
}

export function resetInboxIndexesForTests() {
  indexPromises.real = undefined;
  indexPromises.demo = undefined;
}

type Collections = {
  conversations: Collection<MetaConversationDoc>;
  messages: Collection<MetaMessageDoc>;
  pending: Collection<PendingStatusDoc>;
};

async function collections(store: StoreKind): Promise<Collections> {
  const db = await getChatDb(store);
  return {
    conversations: db.collection("meta_chat_conversations") as Collection<MetaConversationDoc>,
    messages: db.collection("meta_chat_messages") as Collection<MetaMessageDoc>,
    pending: db.collection("meta_chat_pending_statuses") as Collection<PendingStatusDoc>,
  };
}

const indexPromises: Partial<Record<StoreKind, Promise<void>>> = {};

function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

async function ensureIndexes(store: StoreKind) {
  if (!indexPromises[store]) {
    indexPromises[store] = (async () => {
      const { conversations, messages, pending } = await collections(store);
      await conversations.createIndex({ clinicId: 1, updatedAt: -1 });
      await conversations.createIndex({ clinicId: 1, channel: 1, "contact.externalUserId": 1 }, { unique: true });
      await messages.createIndex({ conversationId: 1, createdAt: 1 });
      await messages.createIndex({ clinicId: 1, channel: 1, createdAt: -1 });
      await messages.createIndex({ externalMessageId: 1 }, { sparse: true });
      await pending.createIndex({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

      // Deduplicacion atomica: Meta reintenta los webhooks y dos entregas pueden llegar a la vez.
      // Si la coleccion ya tiene duplicados el indice no se puede crear: se sigue con buscar-e-insertar.
      try {
        await messages.createIndex(
          { clinicId: 1, externalMessageId: 1 },
          { unique: true, partialFilterExpression: { externalMessageId: { $type: "string" } } }
        );
        await messages.createIndex(
          { clinicId: 1, conversationId: 1, clientMessageId: 1 },
          { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } }
        );
      } catch (error) {
        console.error(
          "[meta-chat] no se pudo crear el índice único de deduplicación; revisa mensajes duplicados",
          error instanceof Error ? error.message : error
        );
      }
    })().catch((error) => {
      indexPromises[store] = undefined;
      throw error;
    });
  }
  return indexPromises[store];
}

async function inbox(store: StoreKind = inboxStoreKind()) {
  await ensureIndexes(store);
  return { store, ...(await collections(store)) };
}

// En modo prototipo la sede se siembra con datos de ejemplo la primera vez.
async function prepareInbox(clinicId: string, userId: string) {
  const directory = getInboxDirectory();
  await directory.ensureAccess(clinicId, userId);
  const ctx = await inbox();
  if (ctx.store === "demo") {
    const { ensureDemoSeed } = await import("./demo/demoData");
    const team = await directory.listTeam(clinicId);
    const ordered = [...team.filter((member) => member.id === userId), ...team.filter((member) => member.id !== userId)];
    if (ordered.length === 0) ordered.push({ id: userId, name: await directory.userLabel(userId), role: "", initials: "" });
    await ensureDemoSeed(clinicId, ordered);
  }
  return ctx;
}

// ---------- Mapeo a la interfaz ----------

function mapConversation(doc: MetaConversationDoc, now = new Date()): MetaConversationListItem {
  if (!doc._id) throw new Error("Conversacion meta sin identificador.");
  const window = windowInfo(doc.lastInboundAt ?? null, now);
  return {
    id: doc._id.toHexString(),
    channel: doc.channel,
    status: doc.status,
    unreadCount: doc.unreadCount,
    lastMessageText: doc.lastMessageText,
    lastMessageAt: doc.lastMessageAt ? doc.lastMessageAt.toISOString() : null,
    lastDirection: doc.lastDirection ?? null,
    windowExpiresAt: window.expiresAt ? window.expiresAt.toISOString() : null,
    lastInboundAt: doc.lastInboundAt ? doc.lastInboundAt.toISOString() : null,
    waitingReply: isWaitingReply({ status: doc.status, lastDirection: doc.lastDirection }),
    assignedToUserId: doc.assignedToUserId,
    assignedToLabel: doc.assignedToLabel,
    tags: doc.tags ?? [],
    patientId: doc.patientId ?? null,
    starred: doc.starred === true,
    folder: doc.folder ?? "inbox",
    snoozedUntil: doc.snoozedUntil ? doc.snoozedUntil.toISOString() : null,
    contact: {
      externalUserId: doc.contact.externalUserId,
      displayName: doc.contact.displayName,
      phone: doc.contact.phone,
      username: doc.contact.username,
      avatarUrl: doc.contact.avatarUrl,
      notes: doc.contact.notes,
    },
  };
}

function mapMessage(doc: MetaMessageDoc): MetaMessageItem {
  if (!doc._id) throw new Error("Mensaje meta sin identificador.");
  return {
    id: doc._id.toHexString(),
    conversationId: doc.conversationId.toHexString(),
    channel: doc.channel,
    direction: doc.direction,
    senderType: doc.senderType,
    senderUserId: doc.senderUserId,
    senderLabel: doc.senderLabel,
    text: doc.text,
    status: doc.status,
    errorMessage: doc.errorMessage ?? null,
    templateName: doc.template?.name ?? null,
    attachments: (doc.attachments ?? []).map((item, index) => ({
      index,
      type: item.type,
      mimeType: item.mimeType,
      name: item.name,
      size: item.size ?? null,
      durationSec: item.durationSec ?? null,
      viewable: Boolean(item.mediaId || item.url || item.demoAsset),
    })),
    createdAt: doc.createdAt.toISOString(),
  };
}

async function findConversationIn(ctx: Collections, clinicId: string, conversationId: string) {
  if (!ObjectId.isValid(conversationId)) throw new Error("Conversación no válida.");
  const conversation = await ctx.conversations.findOne({ _id: new ObjectId(conversationId), clinicId });
  if (!conversation || !conversation._id) throw new Error("Conversacion no encontrada.");
  return conversation;
}

function sanitizeIncomingText(text: string | null | undefined) {
  return (text ?? "").trim();
}

function previewText(text: string, attachments: MetaAttachmentDoc[]) {
  if (text) return text;
  const first = attachments[0];
  if (!first) return "";
  if (first.type === "image") return "[Imagen]";
  if (first.type === "audio") return "[Audio]";
  if (first.type === "video") return "[Video]";
  return `[Documento] ${first.name ?? ""}`.trim();
}

async function insertSystemMessage(ctx: Collections, conversation: MetaConversationDoc, text: string, at = new Date()) {
  await ctx.messages.insertOne({
    conversationId: conversation._id as ObjectId,
    clinicId: conversation.clinicId,
    channel: conversation.channel,
    direction: "SYSTEM",
    senderType: "SYSTEM",
    senderUserId: null,
    senderLabel: "Sistema",
    text,
    status: "RECEIVED",
    externalMessageId: null,
    attachments: [],
    createdAt: at,
    rawPayload: null,
  });
}

// ---------- Estados de entrega ----------

const STATUS_RANK: Record<MetaMessageStatus, number> = { RECEIVED: 0, QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };

// No retroceder: un "delivered" atrasado no debe pisar un "read" o un "failed".
const ALLOWED_PREVIOUS: Record<MetaMessageStatus, MetaMessageStatus[]> = {
  RECEIVED: [],
  QUEUED: [],
  SENT: ["QUEUED"],
  DELIVERED: ["QUEUED", "SENT"],
  READ: ["QUEUED", "SENT", "DELIVERED"],
  FAILED: ["QUEUED", "SENT", "DELIVERED"],
};

async function applyStatusToMessage(ctx: Collections, clinicId: string, externalMessageId: string, status: MetaMessageStatus, errorMessage: string | null) {
  const result = await ctx.messages.updateOne(
    { clinicId, externalMessageId, direction: "OUTBOUND", status: { $in: ALLOWED_PREVIOUS[status] } },
    { $set: { status, ...(errorMessage ? { errorMessage } : {}) } }
  );
  return result.matchedCount > 0;
}

async function reconcileIn(ctx: Collections, clinicId: string, externalMessageId: string) {
  const rows = await ctx.pending.find({ clinicId, externalMessageId }).toArray();
  if (rows.length === 0) return;
  rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  for (const row of rows) await applyStatusToMessage(ctx, clinicId, externalMessageId, row.status, row.errorMessage);
  await ctx.pending.deleteMany({ clinicId, externalMessageId });
}

// Aplica los estados que llegaron antes de que el envio guardara su ID externo.
export async function reconcilePendingStatuses(clinicId: string, externalMessageId: string, store: StoreKind = "real") {
  const ctx = await inbox(store);
  await reconcileIn(ctx, clinicId, externalMessageId);
}

// ---------- Envio (texto, plantilla, archivo) ----------

type OutboundDraft = {
  text: string;
  template?: { name: string; language: string } | null;
  attachments?: MetaAttachmentDoc[];
};

async function dispatchOutbound(input: {
  ctx: Collections & { store: StoreKind };
  conversation: MetaConversationDoc;
  userId: string;
  clientMessageId: string | null;
  draft: OutboundDraft;
  send: () => Promise<string | null>;
  failureLabel: string;
}) {
  const { ctx, conversation, userId, clientMessageId, draft } = input;
  const conversationId = conversation._id as ObjectId;
  const clinicId = conversation.clinicId;
  const directory = getInboxDirectory();

  // 2.4: WhatsApp real cuenta para el cupo del mes. Sin cobro por mensaje extra, se avisa antes de enviar.
  const countsQuota = conversation.channel === "WHATSAPP" && ctx.store === "real";
  if (countsQuota) {
    const quota = await WhatsAppQuota.status(clinicId);
    if (!quota.allowed) throw new InboxError(QUOTA_REACHED_MESSAGE, 402, "QUOTA_REACHED");
  }

  const now = new Date();
  const senderLabel = await directory.userLabel(userId);

  let insertedId: ObjectId;
  try {
    const result = await ctx.messages.insertOne({
      conversationId,
      clinicId,
      channel: conversation.channel,
      direction: "OUTBOUND",
      senderType: "USER",
      senderUserId: userId,
      senderLabel,
      text: draft.text,
      status: "QUEUED",
      errorMessage: null,
      clientMessageId,
      template: draft.template ?? null,
      externalMessageId: null,
      attachments: draft.attachments ?? [],
      createdAt: now,
      rawPayload: null,
    });
    insertedId = result.insertedId;
  } catch (error) {
    if (clientMessageId && isDuplicateKey(error)) {
      const previous = await ctx.messages.findOne({ clinicId, conversationId, clientMessageId });
      if (previous) return mapMessage(previous);
    }
    throw error;
  }

  try {
    const externalMessageId = await input.send();
    // Primero el ID, despues el estado y solo si sigue en QUEUED: un "delivered" o "read" que
    // llegue por webhook antes de este punto no se pisa.
    await ctx.messages.updateOne({ _id: insertedId }, { $set: { externalMessageId } });
    await ctx.messages.updateOne(
      { _id: insertedId, status: "QUEUED" },
      { $set: { status: "SENT" satisfies MetaMessageStatus, ...(ctx.store === "demo" ? { demoSentAt: new Date() } : {}) } }
    );
    if (externalMessageId) await reconcileIn(ctx, clinicId, externalMessageId);
    if (countsQuota) await WhatsAppQuota.record(clinicId);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Meta rechazó el mensaje.";
    await ctx.messages.updateOne({ _id: insertedId }, { $set: { status: "FAILED" satisfies MetaMessageStatus, errorMessage: reason } });
    if (error instanceof InboxError) throw new InboxError(`${input.failureLabel}: ${reason}`, error.status, error.code);
    throw new InboxError(`${input.failureLabel}: ${reason}`, 400, "SEND_FAILED");
  }

  // Quien responde una conversacion sin asignar la toma (queda registrado en la conversacion).
  const takeOver = !conversation.assignedToUserId;
  await ctx.conversations.updateOne(
    { _id: conversationId, clinicId },
    {
      $set: {
        ...(takeOver ? { assignedToUserId: userId, assignedToLabel: senderLabel } : {}),
        updatedAt: now,
        lastMessageText: previewText(draft.text, draft.attachments ?? []),
        lastMessageAt: now,
        lastDirection: "OUTBOUND",
        unreadCount: 0,
      },
    }
  );
  if (takeOver) await insertSystemMessage(ctx, conversation, assignmentText(senderLabel, senderLabel, true), new Date(now.getTime() + 1));

  const saved = await ctx.messages.findOne({ _id: insertedId });
  if (!saved) throw new Error("No se pudo guardar el mensaje.");
  return mapMessage(saved);
}

async function previousByClientId(ctx: Collections, conversation: MetaConversationDoc, clientMessageId: string | null) {
  if (!clientMessageId) return null;
  const previous = await ctx.messages.findOne({ clinicId: conversation.clinicId, conversationId: conversation._id, clientMessageId });
  return previous ? mapMessage(previous) : null;
}

async function lastInboundOf(ctx: Collections, conversation: MetaConversationDoc) {
  if (conversation.lastInboundAt !== undefined) return conversation.lastInboundAt ?? null;
  const lastInbound = await ctx.messages.findOne(
    { clinicId: conversation.clinicId, conversationId: conversation._id, direction: "INBOUND" },
    { sort: { createdAt: -1 }, projection: { createdAt: 1 } }
  );
  return lastInbound?.createdAt ?? null;
}

async function requireOpenWindow(ctx: Collections, conversation: MetaConversationDoc) {
  if (conversation.channel === "WEB") return;
  const window = windowInfo(await lastInboundOf(ctx, conversation));
  if (!window.open) throw new InboxError(windowClosedMessage(conversation.channel), 409, "WINDOW_CLOSED");
}

const WEB_SENDER: SendContext = { channel: "WEB", phoneNumberId: null, token: "", connection: null };

async function resolveSender(transport: MessagingTransport, conversation: MetaConversationDoc): Promise<SendContext> {
  if (conversation.channel === "WEB") return WEB_SENDER;
  return transport.resolveSender(conversation.clinicId, conversation.channel, conversation.metaThreadId);
}

// El chat del sitio no se entrega a un tercero: el mensaje queda guardado y el visitante lo lee desde el botón.
function sendTextVia(transport: MessagingTransport, sender: SendContext, to: string, text: string) {
  if (sender.channel === "WEB") return Promise.resolve(null);
  return transport.sendText(sender, to, text);
}

// Conversaciones creadas antes de guardar lastInboundAt: se calcula una vez y queda guardado.
async function backfillLastInbound(ctx: Collections, clinicId: string, rows: MetaConversationDoc[]) {
  const missing = rows.filter((row) => row.lastInboundAt === undefined && row._id);
  for (const row of missing) {
    const last = await ctx.messages.findOne(
      { clinicId, conversationId: row._id as ObjectId, direction: "INBOUND" },
      { sort: { createdAt: -1 }, projection: { createdAt: 1 } }
    );
    row.lastInboundAt = last?.createdAt ?? null;
    await ctx.conversations.updateOne({ _id: row._id, clinicId }, { $set: { lastInboundAt: row.lastInboundAt } });
  }
}

export const MAX_INBOX_CONVERSATIONS = 500;

export class MetaChatService {
  // ---------- Bandeja ----------

  static async priorityCounts(clinicId: string, userId: string, targetMinutes: number, now = Date.now()) {
    const ctx = await prepareInbox(clinicId, userId);
    // El inicio solo necesita cifras de las conversaciones que aparecen en la bandeja.
    const rows = await ctx.conversations.find({ clinicId }, {
      projection: { status: 1, lastDirection: 1, lastInboundAt: 1, lastMessageAt: 1 },
    }).sort({ updatedAt: -1 }).limit(MAX_INBOX_CONVERSATIONS).toArray();
    let waiting = 0;
    let late = 0;
    for (const row of rows) {
      if (!isWaitingReply({ status: row.status, lastDirection: row.lastDirection })) continue;
      waiting += 1;
      const lastInboundAt = row.lastInboundAt ?? row.lastMessageAt;
      if (lastInboundAt && now - lastInboundAt.getTime() >= targetMinutes * 60_000) late += 1;
    }
    return { waiting, late, target: targetMinutes };
  }

  static async listConversations(clinicId: string, userId: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const rows = await ctx.conversations.find({ clinicId }).sort({ updatedAt: -1 }).limit(MAX_INBOX_CONVERSATIONS).toArray();
    await backfillLastInbound(ctx, clinicId, rows);

    const now = new Date();
    const items = rows.map((row) => mapConversation(row, now));
    const summary = {
      total: items.length,
      whatsapp: items.filter((item) => item.channel === "WHATSAPP").length,
      instagram: items.filter((item) => item.channel === "INSTAGRAM").length,
      messenger: items.filter((item) => item.channel === "MESSENGER").length,
      web: items.filter((item) => item.channel === "WEB").length,
      unread: items.reduce((acc, item) => acc + item.unreadCount, 0),
      waitingReply: items.filter((item) => item.waitingReply).length,
    };
    return { items, summary, tabs: tabCounts(items, userId), store: ctx.store };
  }

  static async addInternalNote(clinicId: string, userId: string, conversationId: string, text: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    const author = await getInboxDirectory().userLabel(userId);
    await insertSystemMessage(ctx, conversation, `Nota interna · ${author}: ${text}`);
  }

  /** Búsqueda dentro de los mensajes (D-183): las conversaciones con un mensaje reciente que contiene el texto. */
  static async searchMessages(clinicId: string, userId: string, q: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const needle = fold(q.trim());
    if (needle.length < 3) return [];
    const rows = await ctx.messages.find({ clinicId }).sort({ createdAt: -1, _id: -1 }).limit(4000).toArray();
    const hits = new Map<string, string>();
    for (const r of rows) {
      if (r.direction === "SYSTEM" || !r.text) continue;
      const text = fold(r.text);
      const at = text.indexOf(needle);
      if (at < 0) continue;
      const id = (r.conversationId as ObjectId).toHexString();
      if (hits.has(id)) continue;
      const start = Math.max(0, at - 30);
      hits.set(id, `${start > 0 ? "…" : ""}${r.text.slice(start, at + needle.length + 50)}${at + needle.length + 50 < r.text.length ? "…" : ""}`);
      if (hits.size >= 50) break;
    }
    return Array.from(hits, ([conversationId, snippet]) => ({ conversationId, snippet }));
  }

  static async listMessages(clinicId: string, userId: string, conversationId: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    if (ctx.store === "demo") {
      const { advanceDemoStatuses } = await import("./demo/demoData");
      await advanceDemoStatuses(clinicId, conversation._id as ObjectId);
    }
    const rows = await ctx.messages.find({ clinicId, conversationId: conversation._id }).sort({ createdAt: -1, _id: -1 }).limit(500).toArray();

    rows.reverse();
    if (conversation.lastInboundAt === undefined) {
      const lastInbound = [...rows].reverse().find((row) => row.direction === "INBOUND");
      conversation.lastInboundAt = lastInbound?.createdAt ?? null;
    }
    if (conversation.unreadCount > 0) {
      await ctx.conversations.updateOne({ _id: conversation._id, clinicId }, { $set: { unreadCount: 0 } });
      conversation.unreadCount = 0;
    }
    return { conversation: mapConversation(conversation), items: rows.map(mapMessage) };
  }

  // Estado, asignacion, etiquetas y paciente vinculado. Cada cambio de estado o asignacion deja un
  // mensaje de sistema en la conversacion (visible solo para el equipo).
  static async updateConversation(input: {
    clinicId: string;
    userId: string;
    conversationId: string;
    status?: InboxStatus;
    assignedToUserId?: string | null;
    tags?: string[];
    patient?: { id: string | null; demoProfile?: DemoPatientProfile | null };
    starred?: boolean;
    folder?: "inbox" | "archive" | "spam";
    snoozedUntil?: string | null;
  }) {
    const ctx = await prepareInbox(input.clinicId, input.userId);
    const directory = getInboxDirectory();
    const conversation = await findConversationIn(ctx, input.clinicId, input.conversationId);
    const actor = await directory.userLabel(input.userId);
    const now = new Date();
    const set: Partial<MetaConversationDoc> = {};
    const notes: string[] = [];

    if (input.status && input.status !== conversation.status) {
      set.status = input.status;
      set.statusChangedAt = now;
      notes.push(statusChangeText(actor, input.status));
    }

    if (input.assignedToUserId !== undefined && input.assignedToUserId !== conversation.assignedToUserId) {
      if (input.assignedToUserId === null) {
        set.assignedToUserId = null;
        set.assignedToLabel = null;
        notes.push(assignmentText(actor, null, false));
      } else {
        const team = await directory.listTeam(input.clinicId);
        const member = team.find((item) => item.id === input.assignedToUserId);
        if (!member) throw new InboxError("Esa persona no es parte del equipo de la bandeja de esta sede.", 400, "NOT_IN_TEAM");
        set.assignedToUserId = member.id;
        set.assignedToLabel = member.name;
        notes.push(assignmentText(actor, member.name, member.id === input.userId));
      }
    }

    if (input.tags !== undefined) set.tags = normalizeTags(input.tags);
    if (input.starred !== undefined) set.starred = input.starred;
    if (input.folder !== undefined && input.folder !== (conversation.folder ?? "inbox")) {
      set.folder = input.folder;
      notes.push(input.folder === "archive" ? `${actor} archivó la conversación` : input.folder === "spam" ? `${actor} la marcó como spam` : `${actor} la devolvió a la bandeja`);
    }

    if (input.snoozedUntil !== undefined) {
      const until = input.snoozedUntil ? new Date(input.snoozedUntil) : null;
      set.snoozedUntil = until;
      notes.push(until ? `${actor} pospuso la conversación hasta ${until.toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}` : `${actor} quitó la posposición`);
    }

    if (input.patient !== undefined) {
      if (ctx.store === "demo" && input.patient.demoProfile !== undefined) set.demoProfile = input.patient.demoProfile ?? null;
      if (input.patient.id !== (conversation.patientId ?? null)) {
        set.patientId = input.patient.id;
        notes.push(input.patient.id ? `${actor} vinculó el contacto a un paciente` : `${actor} desvinculó el paciente`);
      }
    }

    if (Object.keys(set).length > 0) {
      await ctx.conversations.updateOne({ _id: conversation._id, clinicId: input.clinicId }, { $set: set });
    }
    for (let index = 0; index < notes.length; index += 1) {
      await insertSystemMessage(ctx, conversation, notes[index], new Date(now.getTime() + index));
    }
    const updated = await findConversationIn(ctx, input.clinicId, input.conversationId);
    return mapConversation(updated);
  }

  // Aviso interno en la conversacion (por ejemplo "Cita agendada ...").
  static async addSystemNote(clinicId: string, userId: string, conversationId: string, text: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    await insertSystemMessage(ctx, conversation, text.slice(0, 500));
  }

  static async getConversation(clinicId: string, userId: string, conversationId: string) {
    const ctx = await prepareInbox(clinicId, userId);
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    return { conversation: mapConversation(conversation), demoProfile: conversation.demoProfile ?? null, store: ctx.store };
  }

  /**
   * Ultimos mensajes de una conversacion en formato simple para la IA.
   * No marca la conversacion como leida ni expone el nombre del contacto.
   */
  static async getRecentTurnsForAi(clinicId: string, userId: string, conversationId: string, limit = 12): Promise<Array<{ from: "CONTACT" | "CLINIC"; text: string }>> {
    const ctx = await prepareInbox(clinicId, userId);
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    const rows = await ctx.messages.find({ clinicId, conversationId: conversation._id }).sort({ createdAt: -1 }).limit(limit * 2).toArray();
    return rows
      .reverse()
      .filter((row) => row.direction !== "SYSTEM" && row.text?.trim())
      .slice(-limit)
      .map((row) => ({ from: row.direction === "INBOUND" ? ("CONTACT" as const) : ("CLINIC" as const), text: row.text }));
  }

  // Conversaciones de la sede con sus ultimos mensajes, para "Preguntar a la IA". Solo lectura.
  static async getAssistantCorpus(clinicId: string, userId: string, options: { maxConversations: number; maxMessages: number }) {
    const ctx = await prepareInbox(clinicId, userId);
    const rows = await ctx.conversations.find({ clinicId }).sort({ updatedAt: -1 }).limit(options.maxConversations).toArray();
    const result = [];
    for (const row of rows) {
      const messages = await ctx.messages.find({ clinicId, conversationId: row._id }).sort({ createdAt: -1 }).limit(options.maxMessages).toArray();
      result.push({ conversation: mapConversation(row), messages: messages.reverse().map(mapMessage) });
    }
    return result;
  }

  static async sendMessage(input: { clinicId: string; userId: string; conversationId: string; text: string; clientMessageId?: string | null }) {
    const text = input.text.trim();
    if (!text) throw new InboxError("El mensaje no puede estar vacío.", 400, "EMPTY");
    if (text.length > 4096) throw new InboxError("El mensaje supera los 4096 caracteres permitidos.", 400, "TOO_LONG");

    const ctx = await prepareInbox(input.clinicId, input.userId);
    const conversation = await findConversationIn(ctx, input.clinicId, input.conversationId);
    const clientMessageId = input.clientMessageId?.trim() || null;
    const previous = await previousByClientId(ctx, conversation, clientMessageId);
    if (previous) return previous;

    const transport = await getTransport();
    const sender = await resolveSender(transport, conversation);
    await requireOpenWindow(ctx, conversation);

    return dispatchOutbound({
      ctx,
      conversation,
      userId: input.userId,
      clientMessageId,
      draft: { text },
      send: () => sendTextVia(transport, sender, conversation.contact.externalUserId, text),
      failureLabel: `No se pudo enviar por ${CHANNEL_LABELS[conversation.channel]}`,
    });
  }

  /**
   * Respuesta automática (bloque 1): sale como mensaje de sistema, sin usuario que la envíe y sin tomar la
   * conversación. Máximo una cada 10 minutos por conversación para no entrar en bucles.
   */
  /** Últimos mensajes de una conversación, para respuestas del sistema (asistente del chat web). Sin control de usuario: no exponer en rutas. */
  static async recentTurnsForSystem(clinicId: string, conversationId: string, limit = 12) {
    const ctx = await inbox();
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    const rows = await ctx.messages
      .find({ clinicId, conversationId: conversation._id, direction: { $in: ["INBOUND", "OUTBOUND"] }, status: { $ne: "FAILED" } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return rows.reverse().map((row) => ({ direction: row.direction, senderType: row.senderType, text: row.text ?? "", createdAt: row.createdAt }));
  }

  static async sendAutoReply(input: { clinicId: string; conversationId: string; text: string; senderLabel?: string }) {
    const text = input.text.trim().slice(0, 4096);
    if (!text) return null;
    // 2.2: la respuesta a un botón de cita usa otra etiqueta y no tiene el límite de 10 minutos (cada botón tiene respuesta).
    const label = input.senderLabel ?? "Respuesta automática";
    const ctx = await inbox();
    const conversation = await findConversationIn(ctx, input.clinicId, input.conversationId);
    const recent = label !== "Respuesta automática" ? null : await ctx.messages.findOne(
      { clinicId: input.clinicId, conversationId: conversation._id, senderLabel: "Respuesta automática", createdAt: { $gt: new Date(Date.now() - 10 * 60_000) } },
      { projection: { _id: 1 } }
    );
    if (recent) return null;
    // 2.4: la respuesta automatica por WhatsApp tambien cuenta; sin cupo ni cobro extra, no se envia.
    const countsQuota = conversation.channel === "WHATSAPP" && ctx.store === "real";
    if (countsQuota && !(await WhatsAppQuota.status(input.clinicId)).allowed) return null;
    const transport = await getTransport();
    const sender = await resolveSender(transport, conversation);
    const now = new Date();
    const { insertedId } = await ctx.messages.insertOne({
      conversationId: conversation._id as ObjectId,
      clinicId: input.clinicId,
      channel: conversation.channel,
      direction: "OUTBOUND",
      senderType: "SYSTEM",
      senderUserId: null,
      senderLabel: label,
      text,
      status: "QUEUED",
      errorMessage: null,
      clientMessageId: null,
      template: null,
      externalMessageId: null,
      attachments: [],
      createdAt: now,
      rawPayload: null,
    });
    try {
      const externalMessageId = await sendTextVia(transport, sender, conversation.contact.externalUserId, text);
      await ctx.messages.updateOne({ _id: insertedId }, { $set: { externalMessageId, status: "SENT" satisfies MetaMessageStatus } });
      if (countsQuota) await WhatsAppQuota.record(input.clinicId);
      await ctx.conversations.updateOne(
        { _id: conversation._id, clinicId: input.clinicId },
        { $set: { updatedAt: now, lastMessageText: text, lastMessageAt: now, lastDirection: "OUTBOUND" } }
      );
      return { id: insertedId.toHexString(), externalMessageId };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Meta rechazó el mensaje.";
      await ctx.messages.updateOne({ _id: insertedId }, { $set: { status: "FAILED" satisfies MetaMessageStatus, errorMessage: reason } });
      return null;
    }
  }

  // Envia una plantilla aprobada: permite escribir fuera de la ventana de 24 h (y dentro de ella tambien).
  static async sendTemplate(input: {
    clinicId: string;
    userId: string;
    conversationId: string;
    templateName: string;
    language: string;
    params: string[];
    marketingOnly?: boolean;
    clientMessageId?: string | null;
  }) {
    const ctx = await prepareInbox(input.clinicId, input.userId);
    const conversation = await findConversationIn(ctx, input.clinicId, input.conversationId);
    if (conversation.channel !== "WHATSAPP") throw new InboxError("Las plantillas solo existen en WhatsApp.", 400, "CHANNEL_NOT_SUPPORTED");
    const clientMessageId = input.clientMessageId?.trim() || null;
    const previous = await previousByClientId(ctx, conversation, clientMessageId);
    if (previous) return previous;

    const transport = await getTransport();
    const sender = await resolveSender(transport, conversation);
    const template = await transport.resolveApprovedTemplate(input.clinicId, sender, input.templateName, input.language);
    if (input.marketingOnly && template.category !== "MARKETING") {
      throw new InboxError("Las campañas usan plantillas aprobadas de marketing.", 400, "TEMPLATE_NOT_ALLOWED");
    }
    if (template.category === "AUTHENTICATION") {
      throw new InboxError("Las plantillas de autenticación no se envían desde la bandeja.", 400, "TEMPLATE_NOT_ALLOWED");
    }
    const params = input.params.map(sanitizeTemplateParam);
    if (params.length !== template.variableCount || params.some((value) => !value)) {
      throw new InboxError(
        template.variableCount === 0 ? "Esta plantilla no lleva variables." : `Completa las ${template.variableCount} variables de la plantilla.`,
        400,
        "PARAMS_INVALID"
      );
    }

    // Limites: rafaga por sede y destinatarios unicos de las ultimas 24 h (250 al inicio, informe 05 s.5).
    if (isRateLimited(`tpl-send:${ctx.store}:${input.clinicId}`, 60)) {
      throw new InboxError("Estás enviando demasiadas plantillas por minuto. Espera un momento.", 429, "RATE_LIMITED");
    }
    const since = new Date(Date.now() - CUSTOMER_SERVICE_WINDOW_MS);
    const recent = await ctx.messages
      .find({ clinicId: input.clinicId, channel: "WHATSAPP", direction: "OUTBOUND", template: { $type: "object" }, createdAt: { $gte: since } })
      .limit(5000)
      .toArray();
    const recipients = new Set(recent.map((row) => row.conversationId.toHexString()));
    const limit = dailyTemplateRecipientLimit();
    if (!recipients.has((conversation._id as ObjectId).toHexString()) && recipients.size >= limit) {
      throw new InboxError(`Llegaste al límite de ${limit} contactos distintos en 24 horas con plantillas. Meta lo sube al verificar tu empresa.`, 429, "RECIPIENT_LIMIT");
    }

    const text = renderTemplate(template.body, params);
    const item = await dispatchOutbound({
      ctx,
      conversation,
      userId: input.userId,
      clientMessageId,
      draft: { text, template: { name: template.name, language: template.language } },
      send: () => transport.sendTemplate(sender, conversation.contact.externalUserId, { name: template.name, language: template.language }, params),
      failureLabel: "No se pudo enviar la plantilla",
    });
    if (ctx.store === "real") await auditTemplateSend(input.clinicId, input.userId, template.name, input.conversationId);
    return item;
  }

  // Envia una foto, audio o documento. Valida tipo y tamano por canal y la firma del archivo.
  static async sendMedia(input: {
    clinicId: string;
    userId: string;
    conversationId: string;
    file: { bytes: Uint8Array; mimeType: string; filename: string };
    caption?: string | null;
    clientMessageId?: string | null;
  }) {
    const ctx = await prepareInbox(input.clinicId, input.userId);
    const conversation = await findConversationIn(ctx, input.clinicId, input.conversationId);
    const clientMessageId = input.clientMessageId?.trim() || null;
    const previous = await previousByClientId(ctx, conversation, clientMessageId);
    if (previous) return previous;

    const mimeType = baseMime(input.file.mimeType);
    const check = validateOutboundAttachment(conversation.channel, mimeType, input.file.bytes.byteLength, appAttachmentCapBytes());
    if (!check.ok) throw new InboxError(check.message, 415, "ATTACHMENT_REJECTED");
    if (!sniffMatchesMime(input.file.bytes, mimeType)) {
      throw new InboxError("El contenido del archivo no coincide con su tipo. Vuelve a exportarlo e intenta de nuevo.", 415, "ATTACHMENT_MISMATCH");
    }
    const caption = input.caption?.trim().slice(0, 1024) || null;
    const filename = input.file.filename.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "archivo";

    const transport = await getTransport();
    const sender = await resolveSender(transport, conversation);
    await requireOpenWindow(ctx, conversation);
    if (isRateLimited(`media-send:${ctx.store}:${input.clinicId}:${input.userId}`, 30)) {
      throw new InboxError("Estás enviando demasiados archivos seguidos. Espera un momento.", 429, "RATE_LIMITED");
    }

    const attachment: MetaAttachmentDoc = { type: check.kind, url: null, mimeType, name: filename, mediaId: null, size: input.file.bytes.byteLength };
    let demoKey: string | null = null;
    if (ctx.store === "demo") {
      demoKey = `upload:${randomBytes(8).toString("hex")}`;
      attachment.demoAsset = demoKey;
      const { saveDemoUpload } = await import("./demo/demoData");
      saveDemoUpload(input.clinicId, demoKey, input.file.bytes, mimeType);
    }

    let uploadedMediaId: string | null = null;
    const item = await dispatchOutbound({
      ctx,
      conversation,
      userId: input.userId,
      clientMessageId,
      draft: { text: caption ?? "", attachments: [attachment] },
      send: async () => {
        const result = await transport.sendMedia(sender, conversation.contact.externalUserId, {
          kind: check.kind,
          bytes: input.file.bytes,
          mimeType,
          filename,
          caption,
        });
        uploadedMediaId = result.mediaId;
        return result.externalMessageId;
      },
      failureLabel: `No se pudo enviar el archivo por ${CHANNEL_LABELS[conversation.channel]}`,
    });
    // WhatsApp: el id del medio subido permite volver a abrirlo desde la bandeja.
    if (uploadedMediaId) {
      await ctx.messages.updateOne({ _id: new ObjectId(item.id) }, { $set: { "attachments.0.mediaId": uploadedMediaId } });
      item.attachments = item.attachments.map((entry) => ({ ...entry, viewable: true }));
    }
    return item;
  }

  // Prototipo: simula un mensaje entrante del contacto (para probar no leidos, ventana y reapertura).
  static async simulateInbound(clinicId: string, userId: string, conversationId: string, text: string) {
    const ctx = await prepareInbox(clinicId, userId);
    if (ctx.store !== "demo") throw new InboxError("Solo disponible en modo prototipo.", 403, "DEMO_ONLY");
    const conversation = await findConversationIn(ctx, clinicId, conversationId);
    return MetaChatService.ingestInboundMessage(
      {
        clinicId,
        channel: conversation.channel,
        externalUserId: conversation.contact.externalUserId,
        displayName: conversation.contact.displayName,
        text,
        externalMessageId: `demo.in.${randomBytes(6).toString("hex")}`,
      },
      "demo"
    );
  }

  // Uso del limite de Meta: contactos distintos con plantilla en 24 h y ultimo mensaje recibido por canal.
  static async channelActivity(clinicId: string, store: StoreKind = inboxStoreKind()) {
    const ctx = await inbox(store);
    const since = new Date(Date.now() - CUSTOMER_SERVICE_WINDOW_MS);
    const recent = await ctx.messages
      .find({ clinicId, channel: "WHATSAPP", direction: "OUTBOUND", template: { $type: "object" }, createdAt: { $gte: since } })
      .limit(5000)
      .toArray();
    const lastInbound: Partial<Record<MetaChannel, string>> = {};
    for (const channel of ["WHATSAPP", "INSTAGRAM", "MESSENGER"] as const) {
      const row = await ctx.conversations.find({ clinicId, channel }).sort({ lastInboundAt: -1 }).limit(1).toArray();
      if (row[0]?.lastInboundAt) lastInbound[channel] = row[0].lastInboundAt.toISOString();
    }
    return {
      templateRecipients24h: new Set(recent.map((row) => row.conversationId.toHexString())).size,
      templateRecipientLimit: dailyTemplateRecipientLimit(),
      lastInbound,
    };
  }

  // ---------- Chat del sitio web (canal WEB) ----------

  /** Mensaje de un visitante del sitio: entra a la bandeja como cualquier otro canal. */
  static async ingestWebMessage(input: { clinicId: string; visitorId: string; displayName: string; email: string | null; phone: string | null; text: string }) {
    const saved = await MetaChatService.ingestInboundMessage(
      {
        clinicId: input.clinicId,
        channel: "WEB",
        externalUserId: webExternalId(input.visitorId),
        displayName: input.displayName,
        phone: input.phone,
        username: input.email,
        text: input.text,
      },
      inboxStoreKind()
    );
    return saved.item;
  }

  /**
   * Lo que ve el visitante: solo sus mensajes y las respuestas enviadas (sin notas internas, avisos del
   * sistema ni mensajes fallidos). De quien responde se muestra solo el primer nombre.
   */
  static async webVisitorMessages(clinicId: string, visitorId: string, after: Date | null) {
    const ctx = await inbox();
    const conversation = await ctx.conversations.findOne({ clinicId, channel: "WEB", "contact.externalUserId": webExternalId(visitorId) });
    if (!conversation?._id) return [];
    const rows = await ctx.messages
      .find({
        clinicId,
        conversationId: conversation._id,
        direction: { $in: ["INBOUND", "OUTBOUND"] },
        status: { $ne: "FAILED" },
        ...(after ? { createdAt: { $gt: after } } : {}),
      })
      .sort({ createdAt: 1 })
      .limit(200)
      .toArray();
    return rows.map((row) => ({
      id: (row._id as ObjectId).toHexString(),
      from: row.direction === "INBOUND" ? ("visitor" as const) : ("clinic" as const),
      author: row.direction === "INBOUND" ? null : row.senderType === "SYSTEM" ? (row.senderLabel === "Asistente virtual" ? "Asistente virtual" : "Respuesta automática") : (row.senderLabel ?? "").trim().split(/\s+/)[0] || "Equipo",
      text: row.text ?? "",
      at: row.createdAt.toISOString(),
    }));
  }

  // ---------- Webhook (siempre el almacen real salvo que se indique otro) ----------

  static async ingestInboundMessage(
    input: {
      clinicId: string;
      channel: MetaChannel;
      externalUserId: string;
      displayName: string;
      phone?: string | null;
      username?: string | null;
      avatarUrl?: string | null;
      notes?: string | null;
      text: string;
      media?: { kind: string; mediaId: string | null; url?: string | null; mimeType: string | null; filename: string | null } | null;
      occurredAt?: Date;
      externalMessageId?: string | null;
      metaThreadId?: string | null;
      metaAccountId?: string | null;
      rawPayload?: Record<string, unknown> | null;
    },
    store: StoreKind = "real"
  ) {
    const text = sanitizeIncomingText(input.text);
    if (!text) throw new Error("El mensaje entrante no contiene texto.");

    const ctx = await inbox(store);

    // Meta reintenta el webhook si no recibe 200 a tiempo: no duplicar ni sumar no leidos.
    if (input.externalMessageId) {
      const existing = await ctx.messages.findOne({ clinicId: input.clinicId, externalMessageId: input.externalMessageId });
      if (existing) return { item: mapMessage(existing), duplicate: true };
    }

    const createdAt = input.occurredAt ?? new Date();
    const conversation = await upsertExternalConversation(ctx, { ...input, incomingAt: createdAt });

    let insertedId: ObjectId;
    try {
      const result = await ctx.messages.insertOne({
        conversationId: conversation._id as ObjectId,
        clinicId: input.clinicId,
        channel: input.channel,
        direction: "INBOUND",
        senderType: "CONTACT",
        senderUserId: null,
        senderLabel: input.displayName.trim() || "Contacto Meta",
        text,
        status: "RECEIVED",
        externalMessageId: input.externalMessageId ?? null,
        attachments: input.media
          ? [{ type: input.media.kind, url: input.media.url ?? null, mimeType: input.media.mimeType, name: input.media.filename, mediaId: input.media.mediaId }]
          : [],
        createdAt,
        rawPayload: input.rawPayload ?? null,
      });
      insertedId = result.insertedId;
    } catch (error) {
      // Dos entregas simultaneas del mismo mensaje: la segunda pierde y no suma no leidos.
      if (input.externalMessageId && isDuplicateKey(error)) {
        const existing = await ctx.messages.findOne({ clinicId: input.clinicId, externalMessageId: input.externalMessageId });
        if (existing) return { item: mapMessage(existing), duplicate: true };
      }
      throw error;
    }

    // Solo si el insert tuvo exito se actualiza la conversacion y se suma el no leido.
    const nextStatus = statusAfterInbound(conversation.status);
    await ctx.conversations.updateOne(
      { _id: conversation._id, clinicId: input.clinicId },
      {
        $set: { lastMessageText: text, updatedAt: createdAt, lastDirection: "INBOUND", ...(nextStatus !== conversation.status ? { status: nextStatus, statusChangedAt: createdAt } : {}) },
        $max: { lastMessageAt: createdAt, lastInboundAt: createdAt },
        $inc: { unreadCount: 1 },
      }
    );
    if (nextStatus !== conversation.status) {
      await insertSystemMessage(ctx, conversation, REOPENED_TEXT, new Date(createdAt.getTime() - 1));
    }

    const saved = await ctx.messages.findOne({ _id: insertedId });
    if (!saved) throw new Error("No se pudo guardar el mensaje entrante.");
    return { item: mapMessage(saved), duplicate: false };
  }

  // Datos para descargar un medio: solo de mensajes de la sede indicada.
  static async findAttachment(clinicId: string, userId: string, messageId: string, index: number) {
    const ctx = await prepareInbox(clinicId, userId);
    if (!ObjectId.isValid(messageId)) throw new Error("Mensaje no válido.");
    const message = await ctx.messages.findOne({ _id: new ObjectId(messageId), clinicId });
    const attachment = message?.attachments?.[index];
    if (!message || !attachment || !(attachment.mediaId || attachment.url || attachment.demoAsset)) throw new Error("Adjunto no encontrado.");
    const conversation = await findConversationIn(ctx, clinicId, message.conversationId.toHexString());
    return {
      attachment,
      channel: message.channel,
      metaThreadId: conversation.metaThreadId,
      store: ctx.store,
      direction: message.direction,
      receivedAt: message.createdAt,
      patientId: conversation.patientId ?? null,
      conversationId: conversation._id.toHexString(),
    };
  }

  static async findContact(clinicId: string, channel: MetaChannel, externalUserId: string, store: StoreKind = "real") {
    const ctx = await inbox(store);
    const conversation = await ctx.conversations.findOne({ clinicId, channel, "contact.externalUserId": externalUserId }, { projection: { contact: 1 } });
    return conversation?.contact ?? null;
  }

  // Estados de entrega que Meta informa por webhook (WhatsApp por id; Messenger/Instagram por id o marca de agua).
  static async applyDeliveryStatus(input: { clinicId: string; externalMessageId: string; status: MetaMessageStatus; errorMessage: string | null }, store: StoreKind = "real") {
    const ctx = await inbox(store);
    const applied = await applyStatusToMessage(ctx, input.clinicId, input.externalMessageId, input.status, input.errorMessage);
    if (applied) return;

    // Puede que el mensaje aun no tenga su ID externo (el estado llego antes que la respuesta
    // de Meta al envio): se guarda y se aplica cuando el envio termine.
    const known = await ctx.messages.findOne(
      { clinicId: input.clinicId, externalMessageId: input.externalMessageId, direction: "OUTBOUND" },
      { projection: { _id: 1 } }
    );
    if (known) return;
    await ctx.pending.updateOne(
      { clinicId: input.clinicId, externalMessageId: input.externalMessageId, status: input.status },
      { $set: { errorMessage: input.errorMessage, createdAt: new Date() } },
      { upsert: true }
    );
  }

  // Messenger informa "entregado"/"leido" con una marca de tiempo: aplica a todo lo enviado antes.
  static async applyReadWatermark(
    input: { clinicId: string; channel: MetaChannel; externalUserId: string; watermark: Date; status: "DELIVERED" | "READ" },
    store: StoreKind = "real"
  ) {
    const ctx = await inbox(store);
    const conversation = await ctx.conversations.findOne({ clinicId: input.clinicId, channel: input.channel, "contact.externalUserId": input.externalUserId });
    if (!conversation?._id) return 0;
    const result = await ctx.messages.updateMany(
      {
        clinicId: input.clinicId,
        conversationId: conversation._id,
        direction: "OUTBOUND",
        createdAt: { $lte: input.watermark },
        status: { $in: ALLOWED_PREVIOUS[input.status] },
      },
      { $set: { status: input.status } }
    );
    return result.modifiedCount;
  }
}

async function upsertExternalConversation(
  ctx: Collections,
  input: {
    clinicId: string;
    channel: MetaChannel;
    externalUserId: string;
    displayName: string;
    phone?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
    notes?: string | null;
    metaThreadId?: string | null;
    metaAccountId?: string | null;
    incomingAt?: Date;
  }
) {
  const now = input.incomingAt ?? new Date();
  const safeDisplayName = input.displayName.trim() || "Contacto Meta";

  // Solo se pisan los datos del contacto que llegan en el evento: un mensaje nuevo
  // no debe borrar notas, avatar o usuario que ya estaban guardados.
  const contactUpdates: Record<string, string | null> = {};
  const optionalContactFields = { phone: input.phone, username: input.username, avatarUrl: input.avatarUrl, notes: input.notes };
  for (const [field, value] of Object.entries(optionalContactFields)) {
    if (value !== undefined) contactUpdates[`contact.${field}`] = value;
  }
  const insertOnlyContactFields = Object.fromEntries(
    Object.keys(optionalContactFields)
      .filter((field) => contactUpdates[`contact.${field}`] === undefined)
      .map((field) => [`contact.${field}`, null])
  );

  await ctx.conversations.updateOne(
    { clinicId: input.clinicId, channel: input.channel, "contact.externalUserId": input.externalUserId },
    {
      $setOnInsert: {
        clinicId: input.clinicId,
        channel: input.channel,
        status: "OPEN" satisfies MetaConversationStatus,
        assignedToUserId: null,
        assignedToLabel: null,
        createdAt: now,
        unreadCount: 0,
        lastMessageText: null,
        lastMessageAt: null,
        lastInboundAt: null,
        tags: [],
        patientId: null,
        ...insertOnlyContactFields,
      },
      $set: {
        updatedAt: now,
        ...(input.metaThreadId !== undefined ? { metaThreadId: input.metaThreadId ?? null } : {}),
        ...(input.metaAccountId !== undefined ? { metaAccountId: input.metaAccountId ?? null } : {}),
        "contact.externalUserId": input.externalUserId,
        "contact.displayName": safeDisplayName,
        ...contactUpdates,
      },
    },
    { upsert: true }
  );

  const conversation = await ctx.conversations.findOne({ clinicId: input.clinicId, channel: input.channel, "contact.externalUserId": input.externalUserId });
  if (!conversation || !conversation._id) throw new Error("No se pudo crear la conversacion Meta.");
  return conversation;
}

export function webExternalId(visitorId: string) {
  return `web_${visitorId}`;
}

export type { TeamMember };

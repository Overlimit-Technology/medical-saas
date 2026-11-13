import { ObjectId } from "mongodb";
import { prisma } from "@/lib/prisma";
import { getMongoDb } from "@/lib/mongodb";
import { findSendingConnection, readConnectionToken } from "./metaConnections";
import { isProduction } from "./metaEnv";
import { sendInstagramText, sendMessengerText, sendWhatsAppTemplateMessage, sendWhatsAppText } from "./metaGraph";
import {
  TemplateError,
  auditTemplateSend,
  dailyTemplateRecipientLimit,
  renderTemplate,
  resolveApprovedTemplate,
  sanitizeTemplateParam,
} from "./metaTemplates";
import { isRateLimited } from "./webhookGuards";

export type MetaChannel = "WHATSAPP" | "INSTAGRAM" | "MESSENGER";
export type MetaConversationStatus = "OPEN" | "PENDING" | "RESOLVED";
export type MetaMessageDirection = "INBOUND" | "OUTBOUND";
export type MetaSenderType = "CONTACT" | "USER" | "SYSTEM";
export type MetaMessageStatus = "RECEIVED" | "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";

// Meta solo permite texto libre dentro de las 24 horas siguientes al ultimo mensaje del contacto.
export const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

const CHANNEL_NAMES: Record<MetaChannel, string> = {
  WHATSAPP: "WhatsApp",
  INSTAGRAM: "Instagram",
  MESSENGER: "Messenger",
};

type MetaConversationDoc = {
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
};

type MetaMessageDoc = {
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
  attachments: Array<{
    type: string;
    url: string | null;
    mimeType: string | null;
    name: string | null;
    // Id del medio en Meta: el archivo se descarga bajo demanda (/api/chat-meta/media), no se guarda aqui.
    mediaId?: string | null;
  }>;
  createdAt: Date;
  rawPayload: Record<string, unknown> | null;
};

export type MetaConversationListItem = {
  id: string;
  channel: MetaChannel;
  status: MetaConversationStatus;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  // Fin de la ventana de 24 h (null = sin mensajes entrantes: ya no se puede responder con texto libre).
  windowExpiresAt: string | null;
  assignedToUserId: string | null;
  assignedToLabel: string | null;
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
  attachments: Array<{ index: number; type: string; mimeType: string | null; name: string | null }>;
  createdAt: string;
};

type ChatDb = { collection(name: string): unknown };

let dbOverride: ChatDb | null = null;
let indexPromise: Promise<void> | null = null;

// Pruebas: reemplaza MongoDB por un doble en memoria.
export function setMetaChatDbForTests(db: ChatDb | null) {
  dbOverride = db;
  indexPromise = null;
}

async function getChatDb(): Promise<ChatDb> {
  if (dbOverride) return dbOverride;
  if (process.env.META_CHAT_STORE === "memory" && !isProduction()) {
    const { getInMemoryChatDb } = await import("./testing/inMemoryMongo");
    return getInMemoryChatDb();
  }
  return (await getMongoDb()) as unknown as ChatDb;
}

function getMetaConversationsCollection() {
  return getChatDb().then((db) => db.collection("meta_chat_conversations") as import("mongodb").Collection<MetaConversationDoc>);
}

function getMetaMessagesCollection() {
  return getChatDb().then((db) => db.collection("meta_chat_messages") as import("mongodb").Collection<MetaMessageDoc>);
}

type PendingStatusDoc = {
  clinicId: string;
  externalMessageId: string;
  status: MetaMessageStatus;
  errorMessage: string | null;
  createdAt: Date;
};

// Estados de entrega que llegaron antes de que se guardara el ID del mensaje enviado.
function getPendingStatusCollection() {
  return getChatDb().then((db) => db.collection("meta_chat_pending_statuses") as import("mongodb").Collection<PendingStatusDoc>);
}

function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

async function ensureIndexes() {
  if (!indexPromise) {
    indexPromise = (async () => {
      const conversations = await getMetaConversationsCollection();
      const messages = await getMetaMessagesCollection();
      const pending = await getPendingStatusCollection();

      await conversations.createIndex({ clinicId: 1, updatedAt: -1 });
      await conversations.createIndex(
        { clinicId: 1, channel: 1, "contact.externalUserId": 1 },
        { unique: true }
      );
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
          "[meta-chat] no se pudo crear el indice unico de deduplicacion; revisa mensajes duplicados",
          error instanceof Error ? error.message : error
        );
      }
    })().catch((error) => {
      indexPromise = null;
      throw error;
    });
  }

  return indexPromise;
}

async function ensureMetaAccess(clinicId: string, userId: string) {
  const membership = await prisma.clinicMembership.findFirst({
    where: {
      clinicId,
      userId,
      status: "ACTIVE",
      user: {
        status: "ACTIVE",
      },
    },
    select: { id: true },
  });

  if (!membership) {
    throw new Error("No tienes acceso a la sede actual.");
  }
}

async function getUserDisplayLabel(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      profile: {
        select: {
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (!user) return "Equipo ZENSYA";

  const name = `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim();
  return name || user.email;
}

function mapConversation(doc: MetaConversationDoc): MetaConversationListItem {
  if (!doc._id) {
    throw new Error("Conversacion meta sin identificador.");
  }

  return {
    id: doc._id.toHexString(),
    channel: doc.channel,
    status: doc.status,
    unreadCount: doc.unreadCount,
    lastMessageText: doc.lastMessageText,
    lastMessageAt: doc.lastMessageAt ? doc.lastMessageAt.toISOString() : null,
    windowExpiresAt: doc.lastInboundAt
      ? new Date(doc.lastInboundAt.getTime() + CUSTOMER_SERVICE_WINDOW_MS).toISOString()
      : null,
    assignedToUserId: doc.assignedToUserId,
    assignedToLabel: doc.assignedToLabel,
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
  if (!doc._id) {
    throw new Error("Mensaje meta sin identificador.");
  }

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
    attachments: (doc.attachments ?? []).flatMap((item, index) =>
      item.mediaId ? [{ index, type: item.type, mimeType: item.mimeType, name: item.name }] : []
    ),
    createdAt: doc.createdAt.toISOString(),
  };
}

async function findConversationById(clinicId: string, conversationId: string) {
  if (!ObjectId.isValid(conversationId)) {
    throw new Error("Conversacion no valida.");
  }

  await ensureIndexes();
  const conversations = await getMetaConversationsCollection();
  const conversation = await conversations.findOne({
    _id: new ObjectId(conversationId),
    clinicId,
  });

  if (!conversation || !conversation._id) {
    throw new Error("Conversacion no encontrada.");
  }

  return conversation;
}

function sanitizeIncomingText(text: string | null | undefined) {
  return (text ?? "").trim();
}

async function dispatchToMeta(
  connection: Parameters<typeof readConnectionToken>[0] & { phoneNumberId: string | null },
  token: string,
  channel: MetaChannel,
  recipientId: string,
  text: string
) {
  if (channel === "WHATSAPP" && connection.phoneNumberId) {
    return sendWhatsAppText({ phoneNumberId: connection.phoneNumberId, token, to: recipientId, text });
  }
  if (channel === "MESSENGER") return sendMessengerText({ token, recipientId, text });
  if (channel === "INSTAGRAM") return sendInstagramText({ token, recipientId, text });
  throw new Error(`${CHANNEL_NAMES[channel]} no esta conectado.`);
}

async function upsertExternalConversation(input: {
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
  incomingText?: string | null;
  incomingAt?: Date;
}) {
  await ensureIndexes();

  const conversations = await getMetaConversationsCollection();
  const now = input.incomingAt ?? new Date();
  const safeDisplayName = input.displayName.trim() || "Contacto Meta";

  // Solo se pisan los datos del contacto que llegan en el evento: un mensaje nuevo
  // no debe borrar notas, avatar o usuario que ya estaban guardados.
  const contactUpdates: Record<string, string | null> = {};
  const optionalContactFields = {
    phone: input.phone,
    username: input.username,
    avatarUrl: input.avatarUrl,
    notes: input.notes,
  };
  for (const [field, value] of Object.entries(optionalContactFields)) {
    if (value !== undefined) contactUpdates[`contact.${field}`] = value;
  }
  const insertOnlyContactFields = Object.fromEntries(
    Object.keys(optionalContactFields)
      .filter((field) => contactUpdates[`contact.${field}`] === undefined)
      .map((field) => [`contact.${field}`, null])
  );

  await conversations.updateOne(
    {
      clinicId: input.clinicId,
      channel: input.channel,
      "contact.externalUserId": input.externalUserId,
    },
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
        ...insertOnlyContactFields,
      },
      $set: {
        updatedAt: now,
        metaThreadId: input.metaThreadId ?? null,
        metaAccountId: input.metaAccountId ?? null,
        "contact.externalUserId": input.externalUserId,
        "contact.displayName": safeDisplayName,
        ...contactUpdates,
      },
    },
    { upsert: true }
  );

  const conversation = await conversations.findOne({
    clinicId: input.clinicId,
    channel: input.channel,
    "contact.externalUserId": input.externalUserId,
  });

  if (!conversation || !conversation._id) {
    throw new Error("No se pudo crear la conversacion Meta.");
  }

  return conversation;
}

// Conversaciones creadas antes de guardar lastInboundAt: se calcula una vez y queda guardado.
async function backfillLastInbound(clinicId: string, rows: MetaConversationDoc[]) {
  const missing = rows.filter((row) => row.lastInboundAt === undefined && row._id);
  if (missing.length === 0) return;
  const messages = await getMetaMessagesCollection();
  const conversations = await getMetaConversationsCollection();
  for (const row of missing) {
    const last = await messages.findOne(
      { clinicId, conversationId: row._id as ObjectId, direction: "INBOUND" },
      { sort: { createdAt: -1 }, projection: { createdAt: 1 } }
    );
    row.lastInboundAt = last?.createdAt ?? null;
    await conversations.updateOne({ _id: row._id, clinicId }, { $set: { lastInboundAt: row.lastInboundAt } });
  }
}

const STATUS_RANK: Record<MetaMessageStatus, number> = {
  RECEIVED: 0,
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 4,
};

// No retroceder: un "delivered" atrasado no debe pisar un "read" o un "failed".
const ALLOWED_PREVIOUS: Record<MetaMessageStatus, MetaMessageStatus[]> = {
  RECEIVED: [],
  QUEUED: [],
  SENT: ["QUEUED"],
  DELIVERED: ["QUEUED", "SENT"],
  READ: ["QUEUED", "SENT", "DELIVERED"],
  FAILED: ["QUEUED", "SENT", "DELIVERED"],
};

async function applyStatusToMessage(
  clinicId: string,
  externalMessageId: string,
  status: MetaMessageStatus,
  errorMessage: string | null
) {
  const messages = await getMetaMessagesCollection();
  const result = await messages.updateOne(
    {
      clinicId,
      externalMessageId,
      direction: "OUTBOUND",
      status: { $in: ALLOWED_PREVIOUS[status] },
    },
    { $set: { status, ...(errorMessage ? { errorMessage } : {}) } }
  );
  return result.matchedCount > 0;
}

// Aplica los estados que llegaron antes de que el envio guardara su ID externo.
export async function reconcilePendingStatuses(clinicId: string, externalMessageId: string) {
  const pending = await getPendingStatusCollection();
  const rows = await pending.find({ clinicId, externalMessageId }).toArray();
  if (rows.length === 0) return;
  rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  for (const row of rows) {
    await applyStatusToMessage(clinicId, externalMessageId, row.status, row.errorMessage);
  }
  await pending.deleteMany({ clinicId, externalMessageId });
}

export class MetaChatService {
  static async listConversations(clinicId: string, userId: string) {
    await ensureMetaAccess(clinicId, userId);
    await ensureIndexes();

    const conversations = await getMetaConversationsCollection();
    const rows = await conversations.find({ clinicId }).sort({ updatedAt: -1 }).limit(100).toArray();
    await backfillLastInbound(clinicId, rows);

    const items = rows.map(mapConversation);
    const summary = {
      total: items.length,
      whatsapp: items.filter((item) => item.channel === "WHATSAPP").length,
      instagram: items.filter((item) => item.channel === "INSTAGRAM").length,
      messenger: items.filter((item) => item.channel === "MESSENGER").length,
      unread: items.reduce((acc, item) => acc + item.unreadCount, 0),
    };

    return { items, summary };
  }

  static async listMessages(clinicId: string, userId: string, conversationId: string) {
    await ensureMetaAccess(clinicId, userId);
    const conversation = await findConversationById(clinicId, conversationId);
    const messages = await getMetaMessagesCollection();

    const rows = await messages
      .find({ clinicId, conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(300)
      .toArray();

    if (conversation.lastInboundAt === undefined) {
      const lastInbound = [...rows].reverse().find((row) => row.direction === "INBOUND");
      conversation.lastInboundAt = lastInbound?.createdAt ?? null;
    }

    const conversations = await getMetaConversationsCollection();
    await conversations.updateOne(
      { _id: conversation._id, clinicId },
      { $set: { unreadCount: 0, updatedAt: new Date() } }
    );

    return {
      conversation: mapConversation(conversation),
      items: rows.map(mapMessage),
    };
  }

  /**
   * Ultimos mensajes de una conversacion en formato simple para la IA.
   * No marca la conversacion como leida ni expone el nombre del contacto.
   */
  static async getRecentTurnsForAi(
    clinicId: string,
    userId: string,
    conversationId: string,
    limit = 12
  ): Promise<Array<{ from: "CONTACT" | "CLINIC"; text: string }>> {
    await ensureMetaAccess(clinicId, userId);
    const conversation = await findConversationById(clinicId, conversationId);
    const messages = await getMetaMessagesCollection();

    const rows = await messages
      .find({ clinicId, conversationId: conversation._id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    return rows
      .reverse()
      .filter((row) => row.text?.trim())
      .map((row) => ({
        from: row.direction === "INBOUND" ? ("CONTACT" as const) : ("CLINIC" as const),
        text: row.text,
      }));
  }

  static async sendMessage(input: {
    clinicId: string;
    userId: string;
    conversationId: string;
    text: string;
    clientMessageId?: string | null;
  }) {
    await ensureMetaAccess(input.clinicId, input.userId);

    const text = input.text.trim();
    if (!text) {
      throw new Error("El mensaje no puede estar vacio.");
    }
    if (text.length > 4096) {
      throw new Error("El mensaje supera los 4096 caracteres que permite WhatsApp.");
    }

    await ensureIndexes();
    const conversation = await findConversationById(input.clinicId, input.conversationId);
    const messages = await getMetaMessagesCollection();
    const conversations = await getMetaConversationsCollection();
    const channelName = CHANNEL_NAMES[conversation.channel];
    const clientMessageId = input.clientMessageId?.trim() || null;

    // Idempotencia: si la interfaz repite el envio (doble clic, reintento), se devuelve el mismo mensaje.
    if (clientMessageId) {
      const previous = await messages.findOne({
        clinicId: input.clinicId,
        conversationId: conversation._id,
        clientMessageId,
      });
      if (previous) return mapMessage(previous);
    }

    const connection = await findSendingConnection(
      input.clinicId,
      conversation.channel,
      conversation.metaThreadId
    );
    if (!connection) {
      throw new Error(`${channelName} no esta conectado. Conectalo en Configuracion > CRM.`);
    }
    const token = readConnectionToken(connection);
    if (!token.ok) {
      throw new Error(`No se puede enviar por ${channelName}: ${token.reason}`);
    }

    let lastInboundAt = conversation.lastInboundAt ?? null;
    if (!lastInboundAt) {
      const lastInbound = await messages.findOne(
        { clinicId: input.clinicId, conversationId: conversation._id, direction: "INBOUND" },
        { sort: { createdAt: -1 }, projection: { createdAt: 1 } }
      );
      lastInboundAt = lastInbound?.createdAt ?? null;
    }
    if (!lastInboundAt || Date.now() - lastInboundAt.getTime() > CUSTOMER_SERVICE_WINDOW_MS) {
            throw new Error(
        `Pasaron mas de 24 horas desde el ultimo mensaje del contacto. ${channelName} solo permite responder dentro de ese plazo${conversation.channel === "WHATSAPP" ? ". Envia una plantilla aprobada para retomar la conversacion" : ""}.`
      );
    }

    const now = new Date();
    const senderLabel = await getUserDisplayLabel(input.userId);

    let insertedId: ObjectId;
    try {
      const result = await messages.insertOne({
        conversationId: conversation._id,
        clinicId: input.clinicId,
        channel: conversation.channel,
        direction: "OUTBOUND",
        senderType: "USER",
        senderUserId: input.userId,
        senderLabel,
        text,
        status: "QUEUED",
        errorMessage: null,
        clientMessageId,
        externalMessageId: null,
        attachments: [],
        createdAt: now,
        rawPayload: null,
      });
      insertedId = result.insertedId;
    } catch (error) {
      if (clientMessageId && isDuplicateKey(error)) {
        const previous = await messages.findOne({
          clinicId: input.clinicId,
          conversationId: conversation._id,
          clientMessageId,
        });
        if (previous) return mapMessage(previous);
      }
      throw error;
    }

    try {
      const externalMessageId = await dispatchToMeta(
        connection,
        token.token,
        conversation.channel,
        conversation.contact.externalUserId,
        text
      );

      // Primero el ID, despues el estado y solo si sigue en QUEUED: un "delivered" o "read" que
      // llegue por webhook antes de este punto no se pisa.
      await messages.updateOne({ _id: insertedId }, { $set: { externalMessageId } });
      await messages.updateOne(
        { _id: insertedId, status: "QUEUED" },
        { $set: { status: "SENT" satisfies MetaMessageStatus } }
      );
      if (externalMessageId) await reconcilePendingStatuses(input.clinicId, externalMessageId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Meta rechazo el mensaje.";
      await messages.updateOne(
        { _id: insertedId },
        { $set: { status: "FAILED" satisfies MetaMessageStatus, errorMessage: reason } }
      );
      throw new Error(`No se pudo enviar por ${channelName}: ${reason}`);
    }

    await conversations.updateOne(
      { _id: conversation._id, clinicId: input.clinicId },
      {
        $set: {
          assignedToUserId: input.userId,
          assignedToLabel: senderLabel,
          updatedAt: now,
          lastMessageText: text,
          lastMessageAt: now,
          unreadCount: 0,
        },
      }
    );

    const saved = await messages.findOne({ _id: insertedId });
    if (!saved) {
      throw new Error("No se pudo guardar el mensaje.");
    }

    return mapMessage(saved);
  }

  // Envia una plantilla aprobada: permite escribir fuera de la ventana de 24 h (y dentro de ella tambien).
  static async sendTemplate(input: {
    clinicId: string;
    userId: string;
    conversationId: string;
    templateName: string;
    language: string;
    params: string[];
    clientMessageId?: string | null;
  }) {
    await ensureMetaAccess(input.clinicId, input.userId);
    await ensureIndexes();
    const conversation = await findConversationById(input.clinicId, input.conversationId);
    if (conversation.channel !== "WHATSAPP") {
      throw new TemplateError("Las plantillas solo existen en WhatsApp.", 400, "CHANNEL_NOT_SUPPORTED");
    }
    const messages = await getMetaMessagesCollection();
    const conversations = await getMetaConversationsCollection();
    const clientMessageId = input.clientMessageId?.trim() || null;

    if (clientMessageId) {
      const previous = await messages.findOne({ clinicId: input.clinicId, conversationId: conversation._id, clientMessageId });
      if (previous) return mapMessage(previous);
    }

    const connection = await findSendingConnection(input.clinicId, conversation.channel, conversation.metaThreadId);
    if (!connection || !connection.phoneNumberId) {
      throw new TemplateError("WhatsApp no esta conectado. Conectalo en Configuracion > CRM.", 409, "NOT_CONNECTED");
    }
    const token = readConnectionToken(connection);
    if (!token.ok) throw new TemplateError(`No se puede enviar por WhatsApp: ${token.reason}`, 409, "TOKEN_UNAVAILABLE");

    const template = await resolveApprovedTemplate(input.clinicId, connection, input.templateName, input.language);
    const params = input.params.map(sanitizeTemplateParam);
    if (params.length !== template.variableCount || params.some((value) => !value)) {
      throw new TemplateError(
        template.variableCount === 0
          ? "Esta plantilla no lleva variables."
          : `Completa las ${template.variableCount} variables de la plantilla.`,
        400,
        "PARAMS_INVALID"
      );
    }

    // Limites: rafaga por sede y destinatarios unicos de las ultimas 24 h (250 al inicio, informe 05 s.5).
    if (isRateLimited(`tpl-send:${input.clinicId}`, 60)) {
      throw new TemplateError("Estas enviando demasiadas plantillas por minuto. Espera un momento.", 429, "RATE_LIMITED");
    }
    const since = new Date(Date.now() - CUSTOMER_SERVICE_WINDOW_MS);
    const recent = await messages
      .find({ clinicId: input.clinicId, channel: "WHATSAPP", direction: "OUTBOUND", template: { $exists: true }, createdAt: { $gte: since } })
      .limit(5000)
      .toArray();
    const recipients = new Set(recent.map((row) => row.conversationId.toHexString()));
    const limit = dailyTemplateRecipientLimit();
    if (!recipients.has((conversation._id as ObjectId).toHexString()) && recipients.size >= limit) {
      throw new TemplateError(
        `Llegaste al limite de ${limit} contactos distintos en 24 horas con plantillas. Meta lo sube al verificar tu empresa.`,
        429,
        "RECIPIENT_LIMIT"
      );
    }

    const now = new Date();
    const senderLabel = await getUserDisplayLabel(input.userId);
    const text = renderTemplate(template.body, params);

    let insertedId: ObjectId;
    try {
      const result = await messages.insertOne({
        conversationId: conversation._id,
        clinicId: input.clinicId,
        channel: "WHATSAPP",
        direction: "OUTBOUND",
        senderType: "USER",
        senderUserId: input.userId,
        senderLabel,
        text,
        status: "QUEUED",
        errorMessage: null,
        clientMessageId,
        template: { name: template.name, language: template.language },
        externalMessageId: null,
        attachments: [],
        createdAt: now,
        rawPayload: null,
      });
      insertedId = result.insertedId;
    } catch (error) {
      if (clientMessageId && isDuplicateKey(error)) {
        const previous = await messages.findOne({ clinicId: input.clinicId, conversationId: conversation._id, clientMessageId });
        if (previous) return mapMessage(previous);
      }
      throw error;
    }

    try {
      const externalMessageId = await sendWhatsAppTemplateMessage({
        phoneNumberId: connection.phoneNumberId,
        token: token.token,
        to: conversation.contact.externalUserId,
        name: template.name,
        language: template.language,
        bodyParameters: params,
      });
      await messages.updateOne({ _id: insertedId }, { $set: { externalMessageId } });
      await messages.updateOne({ _id: insertedId, status: "QUEUED" }, { $set: { status: "SENT" satisfies MetaMessageStatus } });
      if (externalMessageId) await reconcilePendingStatuses(input.clinicId, externalMessageId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Meta rechazo la plantilla.";
      await messages.updateOne({ _id: insertedId }, { $set: { status: "FAILED" satisfies MetaMessageStatus, errorMessage: reason } });
      throw new TemplateError(`No se pudo enviar la plantilla: ${reason}`, 400, "SEND_FAILED");
    }

    await conversations.updateOne(
      { _id: conversation._id, clinicId: input.clinicId },
      { $set: { assignedToUserId: input.userId, assignedToLabel: senderLabel, updatedAt: now, lastMessageText: text, lastMessageAt: now, unreadCount: 0 } }
    );
    await auditTemplateSend(input.clinicId, input.userId, template.name, input.conversationId);

    const saved = await messages.findOne({ _id: insertedId });
    if (!saved) throw new Error("No se pudo guardar el mensaje.");
    return mapMessage(saved);
  }

  static async ingestInboundMessage(input: {
    clinicId: string;
    channel: MetaChannel;
    externalUserId: string;
    displayName: string;
    phone?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
    notes?: string | null;
    text: string;
    media?: { kind: string; mediaId: string; mimeType: string | null; filename: string | null } | null;
    occurredAt?: Date;
    externalMessageId?: string | null;
    metaThreadId?: string | null;
    metaAccountId?: string | null;
    rawPayload?: Record<string, unknown> | null;
  }) {
    const text = sanitizeIncomingText(input.text);
    if (!text) {
      throw new Error("El mensaje entrante no contiene texto.");
    }

    await ensureIndexes();
    const messages = await getMetaMessagesCollection();
    const conversations = await getMetaConversationsCollection();

    // Meta reintenta el webhook si no recibe 200 a tiempo: no duplicar ni sumar no leidos.
    if (input.externalMessageId) {
      const existing = await messages.findOne({
        clinicId: input.clinicId,
        externalMessageId: input.externalMessageId,
      });
      if (existing) return { item: mapMessage(existing), duplicate: true };
    }

    const createdAt = input.occurredAt ?? new Date();
    const conversation = await upsertExternalConversation({
      clinicId: input.clinicId,
      channel: input.channel,
      externalUserId: input.externalUserId,
      displayName: input.displayName,
      phone: input.phone,
      username: input.username,
      avatarUrl: input.avatarUrl,
      notes: input.notes,
      metaThreadId: input.metaThreadId,
      metaAccountId: input.metaAccountId,
      incomingText: text,
      incomingAt: createdAt,
    });

    let insertedId: ObjectId;
    try {
      const result = await messages.insertOne({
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
          ? [{ type: input.media.kind, url: null, mimeType: input.media.mimeType, name: input.media.filename, mediaId: input.media.mediaId }]
          : [],
        createdAt,
        rawPayload: input.rawPayload ?? null,
      });
      insertedId = result.insertedId;
    } catch (error) {
      // Dos entregas simultaneas del mismo mensaje: la segunda pierde y no suma no leidos.
      if (input.externalMessageId && isDuplicateKey(error)) {
        const existing = await messages.findOne({
          clinicId: input.clinicId,
          externalMessageId: input.externalMessageId,
        });
        if (existing) return { item: mapMessage(existing), duplicate: true };
      }
      throw error;
    }

    // Solo si el insert tuvo exito se actualiza la conversacion y se suma el no leido.
    await conversations.updateOne(
      { _id: conversation._id, clinicId: input.clinicId },
      {
        $set: { lastMessageText: text, updatedAt: createdAt },
        $max: { lastMessageAt: createdAt, lastInboundAt: createdAt },
        $inc: { unreadCount: 1 },
      }
    );

    const saved = await messages.findOne({ _id: insertedId });
    if (!saved) {
      throw new Error("No se pudo guardar el mensaje entrante.");
    }

    return { item: mapMessage(saved), duplicate: false };
  }

  // Datos para descargar un medio: solo de mensajes de la sede indicada.
  static async findAttachment(clinicId: string, userId: string, messageId: string, index: number) {
    await ensureMetaAccess(clinicId, userId);
    if (!ObjectId.isValid(messageId)) throw new Error("Mensaje no valido.");
    const messages = await getMetaMessagesCollection();
    const message = await messages.findOne({ _id: new ObjectId(messageId), clinicId });
    const attachment = message?.attachments?.[index];
    if (!message || !attachment?.mediaId) throw new Error("Adjunto no encontrado.");
    const conversation = await findConversationById(clinicId, message.conversationId.toHexString());
    return { attachment, channel: message.channel, metaThreadId: conversation.metaThreadId };
  }

  static async findContact(clinicId: string, channel: MetaChannel, externalUserId: string) {
    await ensureIndexes();
    const conversations = await getMetaConversationsCollection();
    const conversation = await conversations.findOne(
      { clinicId, channel, "contact.externalUserId": externalUserId },
      { projection: { contact: 1 } }
    );
    return conversation?.contact ?? null;
  }

  // Estados de entrega que Meta informa por webhook (hoy solo WhatsApp).
  static async applyDeliveryStatus(input: {
    clinicId: string;
    externalMessageId: string;
    status: MetaMessageStatus;
    errorMessage: string | null;
  }) {
    const applied = await applyStatusToMessage(
      input.clinicId,
      input.externalMessageId,
      input.status,
      input.errorMessage
    );
    if (applied) return;

    // Puede que el mensaje aun no tenga su ID externo (el estado llego antes que la respuesta
    // de Meta al envio): se guarda y se aplica cuando el envio termine.
    const messages = await getMetaMessagesCollection();
    const known = await messages.findOne(
      { clinicId: input.clinicId, externalMessageId: input.externalMessageId, direction: "OUTBOUND" },
      { projection: { _id: 1 } }
    );
    if (known) return;
    await ensureIndexes();
    const pending = await getPendingStatusCollection();
    await pending.updateOne(
      { clinicId: input.clinicId, externalMessageId: input.externalMessageId, status: input.status },
      { $set: { errorMessage: input.errorMessage, createdAt: new Date() } },
      { upsert: true }
    );
  }
}

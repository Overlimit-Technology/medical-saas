import type { MetaConnection } from "@prisma/client";
import { isCrmDemoMode } from "./crmMode";
import { findSendingConnection, readConnectionToken } from "./metaConnections";
import { withRevocationCheck } from "./connectionRevocation";
import {
  MetaGraphError,
  sendInstagramText,
  sendMessagingAttachment,
  sendMessengerText,
  sendWhatsAppMedia,
  sendWhatsAppTemplateMessage,
  sendWhatsAppText,
  uploadMessagingAttachment,
  uploadWhatsAppMedia,
  type OutboundMediaKind,
} from "./metaGraph";
import {
  createClinicTemplate,
  listClinicTemplates,
  resolveApprovedTemplate,
  type CreateTemplateInput,
  type PublicTemplate,
} from "./metaTemplates";
import { CHANNEL_LABELS, type InboxChannel } from "@/domain/messaging/inboxRules";

// Transporte de la bandeja: a quien se le entregan los mensajes salientes.
//  - Real: Graph API de Meta con el token cifrado de la conexion de la sede.
//  - Prototipo (CRM_DEMO_MODE): Meta simulado que acepta los envios y luego genera estados.
// El servicio de la bandeja no sabe cual de los dos usa: al llegar las credenciales reales solo
// cambian las variables de entorno.

export class InboxError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "InboxError";
  }
}

export type SendContext = {
  channel: InboxChannel;
  phoneNumberId: string | null;
  token: string;
  // Fila de MetaConnection (solo transporte real; las plantillas viven en su WABA).
  connection: MetaConnection | null;
};

export type OutboundFile = {
  kind: OutboundMediaKind;
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
  caption: string | null;
};

export interface MessagingTransport {
  readonly kind: "real" | "demo";
  resolveSender(clinicId: string, channel: InboxChannel, metaThreadId: string | null): Promise<SendContext>;
  sendText(ctx: SendContext, to: string, text: string): Promise<string | null>;
  sendTemplate(ctx: SendContext, to: string, template: { name: string; language: string }, params: string[]): Promise<string | null>;
  sendMedia(ctx: SendContext, to: string, file: OutboundFile): Promise<{ externalMessageId: string | null; mediaId: string | null }>;
  listTemplates(clinicId: string, options?: { fresh?: boolean }): Promise<PublicTemplate[]>;
  resolveApprovedTemplate(clinicId: string, ctx: SendContext, name: string, language: string): Promise<PublicTemplate>;
  createTemplate(clinicId: string, userId: string, input: CreateTemplateInput): Promise<{ id: string; status: string; category: string }>;
}

function graphFailure(error: unknown, fallback: string): never {
  if (error instanceof MetaGraphError) throw new InboxError(error.message, error.retryable ? 502 : 400, "GRAPH_ERROR");
  throw error instanceof Error ? error : new Error(fallback);
}

async function sendMediaInner(ctx: SendContext, to: string, file: OutboundFile): Promise<{ externalMessageId: string | null; mediaId: string | null }> {
  if (ctx.channel === "WHATSAPP") {
    if (!ctx.phoneNumberId) throw new InboxError("La conexion de WhatsApp no tiene numero.", 409, "NOT_CONNECTED");
    const mediaId = await uploadWhatsAppMedia({ phoneNumberId: ctx.phoneNumberId, token: ctx.token, bytes: file.bytes, mimeType: file.mimeType, filename: file.filename });
    const externalMessageId = await sendWhatsAppMedia({
      phoneNumberId: ctx.phoneNumberId,
      token: ctx.token,
      to,
      kind: file.kind,
      mediaId,
      caption: file.caption,
      filename: file.filename,
    });
    return { externalMessageId, mediaId };
  }
  const attachmentId = await uploadMessagingAttachment({ token: ctx.token, kind: file.kind, bytes: file.bytes, mimeType: file.mimeType, filename: file.filename });
  const externalMessageId = await sendMessagingAttachment({
    token: ctx.token,
    recipientId: to,
    kind: file.kind,
    attachmentId,
    messenger: ctx.channel === "MESSENGER",
  });
  // Messenger e Instagram no admiten pie de foto: el texto va en un segundo mensaje.
  if (file.caption) {
    if (ctx.channel === "MESSENGER") await sendMessengerText({ token: ctx.token, recipientId: to, text: file.caption });
    else await sendInstagramText({ token: ctx.token, recipientId: to, text: file.caption });
  }
  return { externalMessageId, mediaId: null };
}

export const realTransport: MessagingTransport = {
  kind: "real",

  async resolveSender(clinicId, channel, metaThreadId) {
    const connection = await findSendingConnection(clinicId, channel, metaThreadId);
    if (!connection) {
      throw new InboxError(`${CHANNEL_LABELS[channel]} no está conectado. Conéctalo en Configuración › Conectar WhatsApp e Instagram.`, 409, "NOT_CONNECTED");
    }
    const token = readConnectionToken(connection);
    if (!token.ok) throw new InboxError(`No se puede enviar por ${CHANNEL_LABELS[channel]}: ${token.reason}`, 409, "TOKEN_UNAVAILABLE");
    return { channel, phoneNumberId: connection.phoneNumberId, token: token.token, connection };
  },

  async sendText(ctx, to, text) {
    if (ctx.channel === "WHATSAPP") {
      if (!ctx.phoneNumberId) throw new InboxError("La conexion de WhatsApp no tiene numero.", 409, "NOT_CONNECTED");
      const phoneNumberId = ctx.phoneNumberId;
      return withRevocationCheck(ctx.connection?.id, () => sendWhatsAppText({ phoneNumberId, token: ctx.token, to, text }));
    }
    if (ctx.channel === "MESSENGER") return withRevocationCheck(ctx.connection?.id, () => sendMessengerText({ token: ctx.token, recipientId: to, text }));
    return withRevocationCheck(ctx.connection?.id, () => sendInstagramText({ token: ctx.token, recipientId: to, text }));
  },

  async sendTemplate(ctx, to, template, params) {
    if (ctx.channel !== "WHATSAPP" || !ctx.phoneNumberId) {
      throw new InboxError("Las plantillas solo existen en WhatsApp.", 400, "CHANNEL_NOT_SUPPORTED");
    }
    const phoneNumberId = ctx.phoneNumberId;
    return withRevocationCheck(ctx.connection?.id, () =>
      sendWhatsAppTemplateMessage({
        phoneNumberId,
        token: ctx.token,
        to,
        name: template.name,
        language: template.language,
        bodyParameters: params,
      })
    );
  },

  async sendMedia(ctx, to, file) {
    try {
      return await withRevocationCheck(ctx.connection?.id, () => sendMediaInner(ctx, to, file));
    } catch (error) {
      if (error instanceof InboxError) throw error;
      return graphFailure(error, "No se pudo enviar el archivo.");
    }
  },

  listTemplates(clinicId, options) {
    return listClinicTemplates(clinicId, { fresh: options?.fresh });
  },

  resolveApprovedTemplate(clinicId, ctx, name, language) {
    if (!ctx.connection) throw new InboxError("WhatsApp no esta conectado.", 409, "NOT_CONNECTED");
    return resolveApprovedTemplate(clinicId, ctx.connection, name, language);
  },

  createTemplate(clinicId, userId, input) {
    return createClinicTemplate(clinicId, userId, input);
  },
};

let transportOverride: MessagingTransport | null = null;

// Pruebas: fuerza un transporte.
export function setTransportForTests(transport: MessagingTransport | null) {
  transportOverride = transport;
}

export async function getTransport(): Promise<MessagingTransport> {
  if (transportOverride) return transportOverride;
  if (isCrmDemoMode()) {
    const { demoTransport } = await import("./demo/demoTransport");
    return demoTransport;
  }
  return realTransport;
}

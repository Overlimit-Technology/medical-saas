import { createHmac, timingSafeEqual } from "node:crypto";
import type { MetaChannel, MetaMessageStatus } from "./inboxTypes";

// A que sede pertenece un evento: con una sola app de Meta para todas las sedes, el unico dato
// confiable es el ID del activo que recibio el evento (numero, pagina o cuenta de Instagram).
export type MetaRouteTarget =
  | { kind: "WHATSAPP"; phoneNumberId: string; wabaId: string | null }
  | { kind: "MESSENGER"; pageId: string }
  | { kind: "INSTAGRAM"; accountId: string };

// Medio adjunto. WhatsApp: solo el id (se descarga bajo demanda con el token de la sede).
// Messenger/Instagram: la URL temporal del CDN de Meta (se descarga bajo demanda, solo de hosts de Meta).
export type InboundMedia = {
  kind: "image" | "audio" | "video" | "document" | "sticker";
  mediaId: string | null;
  url?: string | null;
  mimeType: string | null;
  filename: string | null;
};

export type InboundMetaEvent = {
  channel: MetaChannel;
  target: MetaRouteTarget;
  externalUserId: string;
  displayName: string | null;
  phone: string | null;
  text: string;
  media?: InboundMedia | null;
  externalMessageId: string | null;
  occurredAt: Date | undefined;
  metaAccountId: string | null;
  metaThreadId: string | null;
  /** 2.2: payload del botón de respuesta rápida que apretó el contacto (WhatsApp). */
  buttonPayload?: string | null;
  // Solo el mensaje (no el lote completo del webhook, que puede traer otros contactos).
  raw: Record<string, unknown>;
};

export type MetaStatusEvent = {
  target: Extract<MetaRouteTarget, { kind: "WHATSAPP" }>;
  externalMessageId: string;
  status: MetaMessageStatus;
  errorMessage: string | null;
};

// Acuses de Messenger/Instagram: "entregado" o "leido" por id de mensaje o por marca de tiempo.
export type MessagingReceiptEvent = {
  channel: "MESSENGER" | "INSTAGRAM";
  target: Extract<MetaRouteTarget, { kind: "MESSENGER" | "INSTAGRAM" }>;
  externalUserId: string;
  status: "DELIVERED" | "READ";
  mids: string[];
  watermark: Date | null;
};

// Eventos de la cuenta (account_update): hoy solo se registran, sin datos personales.
export type MetaAccountEvent = { wabaId: string | null; event: string };
// PS12: cambios de estado de plantillas y de calidad del número.
export type MetaTemplateEvent = { wabaId: string | null; name: string; language: string | null; event: string; reason: string | null };
/** 2.7: aviso de Lead Ads (solo ids: los datos se piden a Graph con el token de la pagina). */
export type MetaLeadgenEvent = { pageId: string; leadgenId: string; formId: string | null; adId: string | null; adgroupId: string | null; createdTime: number | null };

/** 2.7: cambios `leadgen` de las paginas (object "page", entry[].changes[]). */
export function parseLeadgen(payload: Record<string, unknown>): MetaLeadgenEvent[] {
  if (payload.object !== "page") return [];
  const out: MetaLeadgenEvent[] = [];
  for (const entry of asArray(payload.entry)) {
    for (const change of asArray(entry.changes)) {
      if (asString(change.field) !== "leadgen") continue;
      const value = asRecord(change.value);
      const leadgenId = asMetaId(value?.leadgen_id);
      const pageId = asMetaId(value?.page_id) ?? asMetaId(entry.id);
      if (!leadgenId || !pageId) continue;
      const created = Number(value?.created_time);
      out.push({
        pageId,
        leadgenId,
        formId: asMetaId(value?.form_id),
        adId: asMetaId(value?.ad_id),
        adgroupId: asMetaId(value?.adgroup_id),
        createdTime: Number.isFinite(created) && created > 0 ? created : null,
      });
    }
  }
  return out;
}

export type MetaQualityEvent = { wabaId: string | null; displayPhoneNumber: string | null; event: string; currentLimit: string | null };

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(asRecord).filter((item): item is Json => item !== null) : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// Los IDs de activos de Meta son numericos: cualquier otra cosa se descarta antes de buscar en la base.
export function asMetaId(value: unknown): string | null {
  const text = typeof value === "number" ? String(value) : asString(value);
  return text && /^\d{1,32}$/.test(text) ? text : null;
}

// Meta firma el cuerpo exacto con el App Secret de la app: la firma se calcula sobre el texto crudo.
export function isValidMetaSignature(rawBody: string, header: string | null, secret: string) {
  if (!secret || !header || !/^sha256=[0-9a-fA-F]{64}$/.test(header)) return false;
  const received = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function signMetaBody(rawBody: string, secret: string) {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

function withCaption(label: string, caption: unknown) {
  const text = asString(caption);
  return text ? `${label} ${text}` : label;
}

// 2.2: botón de plantilla (`button.payload`) o botón interactivo (`interactive.button_reply.id`).
export function whatsappButtonPayload(message: Json): string | null {
  const type = asString(message.type);
  if (type === "button") return asString(asRecord(message.button)?.payload);
  if (type === "interactive") return asString(asRecord(asRecord(message.interactive)?.button_reply)?.id);
  return null;
}

// Los mensajes no textuales se guardan como una etiqueta legible en la bandeja.
function whatsappMessageText(message: Json): string | null {
  const type = asString(message.type);
  switch (type) {
    case "text":
      return asString(asRecord(message.text)?.body);
    case "image":
      return withCaption("[Imagen]", asRecord(message.image)?.caption);
    case "video":
      return withCaption("[Video]", asRecord(message.video)?.caption);
    case "audio":
      return "[Audio]";
    case "document":
      return withCaption("[Documento]", asRecord(message.document)?.filename);
    case "sticker":
      return "[Sticker]";
    case "location": {
      const location = asRecord(message.location);
      return withCaption("[Ubicacion]", location?.name ?? location?.address);
    }
    case "contacts":
      return "[Contacto compartido]";
    case "button":
      return asString(asRecord(message.button)?.text);
    case "interactive": {
      const interactive = asRecord(message.interactive);
      return (
        asString(asRecord(interactive?.button_reply)?.title) ??
        asString(asRecord(interactive?.list_reply)?.title)
      );
    }
    case "reaction":
    case "system":
    case "request_welcome":
      return null;
    default:
      return "[Mensaje no soportado]";
  }
}

const MEDIA_KINDS = ["image", "audio", "video", "document", "sticker"] as const;

export function whatsappMedia(message: Json): InboundMedia | null {
  const type = asString(message.type);
  const kind = MEDIA_KINDS.find((item) => item === type);
  if (!kind) return null;
  const body = asRecord(message[kind]);
  const mediaId = asMetaId(body?.id);
  if (!body || !mediaId) return null;
  return {
    kind,
    mediaId,
    mimeType: asString(body.mime_type)?.slice(0, 100) ?? null,
    filename: asString(body.filename)?.slice(0, 200) ?? null,
  };
}

const ATTACHMENT_LABELS: Record<string, string> = {
  image: "[Imagen]",
  video: "[Video]",
  audio: "[Audio]",
  file: "[Archivo]",
  share: "[Publicacion compartida]",
  story_mention: "[Mencion en historia]",
  ig_reel: "[Reel]",
  reel: "[Reel]",
  template: "[Plantilla]",
  fallback: "[Enlace]",
};

function messagingMessageText(message: Json): string | null {
  const text = asString(message.text);
  if (text) return text;
  const attachment = asArray(message.attachments)[0];
  if (attachment) {
    return ATTACHMENT_LABELS[asString(attachment.type) ?? ""] ?? "[Adjunto]";
  }
  return null;
}

const MESSAGING_MEDIA_KINDS: Record<string, InboundMedia["kind"]> = { image: "image", audio: "audio", video: "video", file: "document" };

// Primer adjunto con URL https (Messenger/Instagram). La URL vence: se abre bajo demanda desde la bandeja.
export function messagingMedia(message: Json): InboundMedia | null {
  for (const attachment of asArray(message.attachments)) {
    const kind = MESSAGING_MEDIA_KINDS[asString(attachment.type) ?? ""];
    const url = asString(asRecord(attachment.payload)?.url);
    if (!kind || !url || url.length > 2048 || !/^https?:\/\//.test(url)) continue;
    return { kind, mediaId: null, url, mimeType: null, filename: null };
  }
  return null;
}

function parseWhatsApp(payload: Json) {
  const inbound: InboundMetaEvent[] = [];
  const statuses: MetaStatusEvent[] = [];
  const accountEvents: MetaAccountEvent[] = [];
  const templateEvents: MetaTemplateEvent[] = [];
  const qualityEvents: MetaQualityEvent[] = [];

  for (const entry of asArray(payload.entry)) {
    const wabaId = asMetaId(entry.id);

    for (const change of asArray(entry.changes)) {
      const value = asRecord(change.value);
      if (!value) continue;

      if (asString(change.field) === "account_update") {
        const event = asString(value.event);
        if (event) accountEvents.push({ wabaId, event: event.slice(0, 64) });
        continue;
      }
      if (asString(change.field) === "message_template_status_update") {
        const name = asString(value.message_template_name);
        const event = asString(value.event);
        if (name && event) {
          templateEvents.push({ wabaId, name: name.slice(0, 120), language: asString(value.message_template_language), event: event.slice(0, 40), reason: asString(value.reason) });
        }
        continue;
      }
      if (asString(change.field) === "phone_number_quality_update") {
        const event = asString(value.event);
        if (event) {
          qualityEvents.push({ wabaId, displayPhoneNumber: asString(value.display_phone_number), event: event.slice(0, 40), currentLimit: asString(value.current_limit) });
        }
        continue;
      }

      const metadata = asRecord(value.metadata);
      // Sin phone_number_id valido no hay a que sede asignar el evento: se descarta.
      const phoneNumberId = asMetaId(metadata?.phone_number_id);
      if (!phoneNumberId) continue;
      const target = { kind: "WHATSAPP", phoneNumberId, wabaId } as const;
      const displayPhone = asString(metadata?.display_phone_number);
      const contacts = asArray(value.contacts);

      for (const message of asArray(value.messages)) {
        const from = asString(message.from);
        const text = whatsappMessageText(message);
        if (!from || !text) continue;

        const contact = contacts.find((item) => asString(item.wa_id) === from) ?? contacts[0];
        const timestamp = Number(message.timestamp);

        inbound.push({
          channel: "WHATSAPP",
          target,
          externalUserId: from,
          displayName: asString(asRecord(contact?.profile)?.name),
          phone: from,
          text,
          media: whatsappMedia(message),
          externalMessageId: asString(message.id),
          occurredAt: Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp * 1000) : undefined,
          metaAccountId: displayPhone,
          metaThreadId: phoneNumberId,
          buttonPayload: whatsappButtonPayload(message),
          raw: message,
        });
      }

      for (const status of asArray(value.statuses)) {
        const id = asString(status.id);
        const mapped = mapWhatsAppStatus(asString(status.status));
        if (!id || !mapped) continue;

        const error = asArray(status.errors)[0];
        statuses.push({
          target,
          externalMessageId: id,
          status: mapped,
          errorMessage: error ? describeWhatsAppError(error) : null,
        });
      }
    }
  }

  return { inbound, statuses, accountEvents, templateEvents, qualityEvents };
}

function mapWhatsAppStatus(status: string | null): MetaMessageStatus | null {
  if (status === "sent") return "SENT";
  if (status === "delivered") return "DELIVERED";
  if (status === "read") return "READ";
  if (status === "failed") return "FAILED";
  return null;
}

function describeWhatsAppError(error: Json) {
  const code = Number(error.code);
  if (code === 131047) {
    return "Pasaron mas de 24 horas desde el ultimo mensaje del paciente; WhatsApp exige una plantilla aprobada.";
  }
  if (code === 131026) return "El numero no tiene WhatsApp o no puede recibir el mensaje.";
  if (code === 131042) return "Falta un metodo de pago en la cuenta de WhatsApp Business.";
  return (
    asString(asRecord(error.error_data)?.details) ??
    asString(error.message) ??
    asString(error.title) ??
    "WhatsApp no pudo entregar el mensaje."
  );
}

function parseMessaging(payload: Json, channel: "MESSENGER" | "INSTAGRAM") {
  const inbound: InboundMetaEvent[] = [];
  const receipts: MessagingReceiptEvent[] = [];

  for (const entry of asArray(payload.entry)) {
    // entry.id es la pagina (Messenger) o la cuenta profesional (Instagram) que recibio el mensaje.
    const accountId = asMetaId(entry.id);
    if (!accountId) continue;
    const target =
      channel === "MESSENGER" ? ({ kind: "MESSENGER", pageId: accountId } as const) : ({ kind: "INSTAGRAM", accountId } as const);

    for (const event of asArray(entry.messaging)) {
      const contactId = asMetaId(asRecord(event.sender)?.id);
      // Acuses de entrega y lectura (el "sender" es el contacto).
      const delivery = asRecord(event.delivery);
      const read = asRecord(event.read);
      if ((delivery || read) && contactId && contactId !== accountId) {
        const receipt = (delivery ?? read) as Json;
        const mids = [
          ...(Array.isArray(receipt.mids) ? receipt.mids : []),
          ...(receipt.mid !== undefined ? [receipt.mid] : []),
        ]
          .map(asString)
          .filter((mid): mid is string => Boolean(mid))
          .slice(0, 100);
        const watermark = Number(receipt.watermark);
        receipts.push({
          channel,
          target,
          externalUserId: contactId,
          status: read ? "READ" : "DELIVERED",
          mids,
          watermark: Number.isFinite(watermark) && watermark > 0 ? new Date(watermark) : null,
        });
        continue;
      }

      const message = asRecord(event.message);
      // Los "echo" son los mensajes que envia la propia cuenta (incluidos los nuestros).
      if (!message || message.is_echo === true || message.is_deleted === true) continue;

      const senderId = asMetaId(asRecord(event.sender)?.id);
      const text = messagingMessageText(message);
      if (!senderId || !text || senderId === accountId) continue;

      const timestamp = Number(event.timestamp);
      inbound.push({
        channel,
        target,
        externalUserId: senderId,
        displayName: null,
        phone: null,
        text,
        media: messagingMedia(message),
        externalMessageId: asString(message.mid),
        occurredAt: Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp) : undefined,
        metaAccountId: accountId,
        metaThreadId: asMetaId(asRecord(event.recipient)?.id),
        raw: message,
      });
    }
  }

  return { inbound, receipts };
}

export function parseMetaWebhook(payload: Json): {
  inbound: InboundMetaEvent[];
  statuses: MetaStatusEvent[];
  receipts: MessagingReceiptEvent[];
  accountEvents: MetaAccountEvent[];
  templateEvents: MetaTemplateEvent[];
  qualityEvents: MetaQualityEvent[];
} {
  const object = asString(payload.object);
  const none = { templateEvents: [], qualityEvents: [] };
  if (object === "whatsapp_business_account") return { ...parseWhatsApp(payload), receipts: [] };
  if (object === "page") return { ...parseMessaging(payload, "MESSENGER"), statuses: [], accountEvents: [], ...none };
  if (object === "instagram") return { ...parseMessaging(payload, "INSTAGRAM"), statuses: [], accountEvents: [], ...none };
  return { inbound: [], statuses: [], receipts: [], accountEvents: [], ...none };
}

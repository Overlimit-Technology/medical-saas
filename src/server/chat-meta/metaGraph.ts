import { getGraphUrl } from "./metaEnv";

// Cliente minimo de Graph API (fetch nativo). Todas las llamadas son servidor a servidor.
// La URL base solo se puede cambiar fuera de produccion (META_GRAPH_BASE_URL) para usar
// el servidor falso de tests/fakes.
const REQUEST_TIMEOUT_MS = 10_000;

export class MetaGraphError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly subcode: number | null,
    readonly httpStatus: number | null = null
  ) {
    super(message);
    this.name = "MetaGraphError";
  }

  // Errores que tiene sentido reintentar (red, timeout, limites de Meta, 5xx).
  get retryable() {
    return this.httpStatus === null || this.httpStatus >= 500 || this.code === 4 || this.code === 80007 || this.code === 131056;
  }
}

type GraphErrorBody = {
  error?: {
    message?: string;
    code?: number;
    error_subcode?: number;
    error_user_msg?: string;
    error_data?: { details?: string };
  };
};

// Traduce los errores de Meta que mas aparecen al conectar una sede o responder un mensaje.
export function friendlyGraphMessage(code: number | null, subcode: number | null, fallback: string) {
  if (code === 100 && subcode === 36007) {
    return "El codigo de autorizacion de Meta expiro (dura 30 segundos). Vuelve a pulsar \"Conectar WhatsApp\".";
  }
  if (code === 100 && subcode === 36009) {
    return "El codigo de autorizacion de Meta ya fue usado. Vuelve a pulsar \"Conectar WhatsApp\".";
  }
  if (code === 190) return "El token de Meta expiro o fue revocado. Desconecta y vuelve a conectar WhatsApp.";
  if (code === 10 && subcode === 2018278) {
    return "Pasaron mas de 24 horas desde el ultimo mensaje del contacto; Meta no permite responder con texto libre.";
  }
  if (code === 100 && subcode === 33) {
    return "El ID no existe o el token no tiene acceso a esa cuenta. Revisa los permisos concedidos en el flujo de Meta.";
  }
  if (code === 133005) return "El PIN de verificacion en dos pasos del numero no coincide. Desactiva la verificacion en dos pasos del numero en WhatsApp Manager e intenta de nuevo.";
  if (code === 133010) return "El numero no esta registrado en WhatsApp Cloud API todavia. Reintenta la conexion.";
  if (code === 133015) return "El numero se elimino hace poco; Meta pide esperar unos minutos antes de registrarlo de nuevo.";
  if (subcode === 2388023) return "Ya existe una plantilla con ese nombre en ese idioma. Cambia el nombre.";
  if (code === 132001) return "La plantilla no existe o no esta aprobada en ese idioma.";
  if (code === 132000) return "La cantidad de variables no coincide con la plantilla.";
  if (code === 132012) return "El formato de una variable no es valido para la plantilla.";
  if (code === 132015 || code === 132016) return "Meta pauso o deshabilito esta plantilla por baja calidad. Usa otra plantilla.";
  if (code === 131049) return "Meta no entrego el mensaje para mantener una buena experiencia del contacto. Intenta mas tarde.";
  if (code === 131026) return "El mensaje no se pudo entregar: el numero no tiene WhatsApp o no acepto los terminos.";
  if (code === 200 || code === 10) return `Falta un permiso de Meta (revisa App Review y los permisos del flujo): ${fallback}`;
  if (code === 131030) return "Numero no permitido: con el numero de prueba solo puedes escribir a los numeros registrados en Meta.";
  if (code === 131047) return "Pasaron mas de 24 horas desde el ultimo mensaje del contacto; WhatsApp exige una plantilla aprobada.";
  if (code === 131042) return "Falta un metodo de pago en la cuenta de WhatsApp Business (WhatsApp Manager).";
  if (code === 4 || code === 80007 || code === 131056) return "Meta limito temporalmente las solicitudes. Intenta de nuevo en unos minutos.";
  return fallback;
}

export type GraphRequestOptions = {
  token?: string;
  method?: "GET" | "POST" | "DELETE";
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  timeoutMs?: number;
};

export async function graphRequest<T>(path: string, options: GraphRequestOptions = {}): Promise<T> {
  const url = new URL(`${getGraphUrl()}/${path.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });

    const data = (await res.json().catch(() => ({}))) as T & GraphErrorBody;
    if (!res.ok || data.error) {
      const code = data.error?.code ?? null;
      const subcode = data.error?.error_subcode ?? null;
      const raw =
        data.error?.error_user_msg ||
        data.error?.error_data?.details ||
        data.error?.message ||
        `Meta respondio ${res.status}.`;
      throw new MetaGraphError(friendlyGraphMessage(code, subcode, raw), code, subcode, res.status);
    }
    return data;
  } catch (error) {
    if (error instanceof MetaGraphError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new MetaGraphError("Meta no respondio a tiempo. Intenta de nuevo.", null, null);
    }
    throw new MetaGraphError("No se pudo contactar a Meta.", null, null);
  } finally {
    clearTimeout(timeout);
  }
}

// ---------- Embedded Signup (informe 05, seccion 3, paso 6) ----------

// GET /oauth/access_token?client_id&client_secret&code -> token de negocio del cliente.
export async function exchangeCodeForToken(input: { appId: string; appSecret: string; code: string }) {
  const data = await graphRequest<{ access_token?: string; token_type?: string; expires_in?: number }>(
    "oauth/access_token",
    { query: { client_id: input.appId, client_secret: input.appSecret, code: input.code } }
  );
  if (!data.access_token) {
    throw new MetaGraphError("Meta no devolvio un token al canjear el codigo.", null, null);
  }
  return {
    accessToken: data.access_token,
    expiresInSeconds: typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : null,
  };
}

// Numeros del WABA: sirve para comprobar que el token realmente da acceso a ese numero.
export async function listWabaPhoneNumbers(wabaId: string, token: string) {
  const data = await graphRequest<{
    data?: Array<{ id?: string; display_phone_number?: string; verified_name?: string }>;
  }>(`${wabaId}/phone_numbers`, { token, query: { fields: "id,display_phone_number,verified_name" } });
  return (data.data ?? []).filter((item): item is { id: string; display_phone_number?: string; verified_name?: string } =>
    Boolean(item.id)
  );
}

// POST /{WABA_ID}/subscribed_apps: la app recibe los webhooks de esa cuenta.
export async function subscribeAppToWaba(wabaId: string, token: string) {
  const res = await graphRequest<{ success?: boolean }>(`${wabaId}/subscribed_apps`, { token, method: "POST" });
  if (res.success !== true) throw new MetaGraphError("Meta no confirmo la suscripcion de la app a la cuenta.", null, null);
}

export async function unsubscribeAppFromWaba(wabaId: string, token: string) {
  await graphRequest<{ success?: boolean }>(`${wabaId}/subscribed_apps`, { token, method: "DELETE" });
}

// POST /{PHONE_NUMBER_ID}/register con el PIN de 6 digitos (verificacion en dos pasos).
export async function registerPhoneNumber(phoneNumberId: string, pin: string, token: string) {
  const res = await graphRequest<{ success?: boolean }>(`${phoneNumberId}/register`, {
    token,
    method: "POST",
    body: { messaging_product: "whatsapp", pin },
  });
  if (res.success !== true) throw new MetaGraphError("Meta no confirmo el registro del numero.", null, null);
}

// ---------- Envio de mensajes ----------

export async function sendWhatsAppText(input: { phoneNumberId: string; token: string; to: string; text: string }) {
  const data = await graphRequest<{ messages?: Array<{ id?: string }> }>(`${input.phoneNumberId}/messages`, {
    token: input.token,
    method: "POST",
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.to,
      type: "text",
      text: { preview_url: false, body: input.text },
    },
  });
  return data.messages?.[0]?.id ?? null;
}

// ---------- Plantillas (WhatsApp Business Management API) ----------

export type GraphTemplateComponent = { type: string; text?: string; format?: string };
export type GraphTemplate = {
  id?: string;
  name: string;
  status: string;
  category: string;
  language: string;
  rejected_reason?: string;
  components?: GraphTemplateComponent[];
};

// GET /{WABA_ID}/message_templates (permiso whatsapp_business_management).
export async function listMessageTemplates(wabaId: string, token: string) {
  const data = await graphRequest<{ data?: GraphTemplate[] }>(`${wabaId}/message_templates`, {
    token,
    query: { fields: "name,status,category,language,components,rejected_reason", limit: "100" },
  });
  return (data.data ?? []).filter((item) => item && typeof item.name === "string");
}

// POST /{WABA_ID}/message_templates: la plantilla nace en PENDING hasta que Meta la revisa.
export async function createMessageTemplate(
  wabaId: string,
  token: string,
  body: { name: string; category: "UTILITY" | "MARKETING" | "AUTHENTICATION"; language: string; components: Array<Record<string, unknown>> }
) {
  const data = await graphRequest<{ id?: string; status?: string; category?: string }>(`${wabaId}/message_templates`, {
    token,
    method: "POST",
    body,
  });
  if (!data.id) throw new MetaGraphError("Meta no confirmo la creacion de la plantilla.", null, null);
  return { id: data.id, status: data.status ?? "PENDING", category: data.category ?? body.category };
}

// POST /{PHONE_NUMBER_ID}/messages con type "template" (permite escribir fuera de la ventana de 24 h).
export async function sendWhatsAppTemplateMessage(input: {
  phoneNumberId: string;
  token: string;
  to: string;
  name: string;
  language: string;
  bodyParameters: string[];
  /** 2.2: payload de cada botón de respuesta rápida, en orden (vuelve en el webhook cuando el paciente lo aprieta). */
  quickReplyPayloads?: string[];
}) {
  const components: Array<Record<string, unknown>> = [];
  if (input.bodyParameters.length) components.push({ type: "body", parameters: input.bodyParameters.map((text) => ({ type: "text", text })) });
  (input.quickReplyPayloads ?? []).forEach((payload, index) =>
    components.push({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload }] })
  );
  const data = await graphRequest<{ messages?: Array<{ id?: string }> }>(`${input.phoneNumberId}/messages`, {
    token: input.token,
    method: "POST",
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.to,
      type: "template",
      template: {
        name: input.name,
        language: { code: input.language },
        ...(components.length ? { components } : {}),
      },
    },
  });
  return data.messages?.[0]?.id ?? null;
}

// ---------- Subida de archivos (multipart) ----------

export async function graphUpload<T>(path: string, token: string, form: FormData, timeoutMs = 30_000): Promise<T> {
  const url = new URL(`${getGraphUrl()}/${path.replace(/^\//, "")}`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as T & GraphErrorBody;
    if (!res.ok || data.error) {
      const code = data.error?.code ?? null;
      const subcode = data.error?.error_subcode ?? null;
      const raw = data.error?.error_user_msg || data.error?.message || `Meta respondio ${res.status}.`;
      throw new MetaGraphError(friendlyGraphMessage(code, subcode, raw), code, subcode, res.status);
    }
    return data;
  } catch (error) {
    if (error instanceof MetaGraphError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new MetaGraphError("Meta no respondio a tiempo al subir el archivo.", null, null);
    }
    throw new MetaGraphError("No se pudo subir el archivo a Meta.", null, null);
  } finally {
    clearTimeout(timeout);
  }
}

function fileBlob(bytes: Uint8Array, mimeType: string) {
  return new Blob([new Uint8Array(bytes)], { type: mimeType });
}

export type OutboundMediaKind = "image" | "audio" | "document";

// WhatsApp: POST /{PHONE_NUMBER_ID}/media (multipart) devuelve el id del medio; luego se envia por id.
export async function uploadWhatsAppMedia(input: { phoneNumberId: string; token: string; bytes: Uint8Array; mimeType: string; filename: string }) {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", input.mimeType);
  form.set("file", fileBlob(input.bytes, input.mimeType), input.filename);
  const data = await graphUpload<{ id?: string }>(`${input.phoneNumberId}/media`, input.token, form);
  if (!data.id) throw new MetaGraphError("Meta no devolvio el id del archivo subido.", null, null);
  return data.id;
}

export async function sendWhatsAppMedia(input: {
  phoneNumberId: string;
  token: string;
  to: string;
  kind: OutboundMediaKind;
  mediaId: string;
  caption?: string | null;
  filename?: string | null;
}) {
  const media: Record<string, unknown> = { id: input.mediaId };
  if (input.caption && input.kind !== "audio") media.caption = input.caption;
  if (input.kind === "document" && input.filename) media.filename = input.filename;
  const data = await graphRequest<{ messages?: Array<{ id?: string }> }>(`${input.phoneNumberId}/messages`, {
    token: input.token,
    method: "POST",
    body: { messaging_product: "whatsapp", recipient_type: "individual", to: input.to, type: input.kind, [input.kind]: media },
  });
  return data.messages?.[0]?.id ?? null;
}

const MESSAGING_ATTACHMENT_TYPE: Record<OutboundMediaKind, string> = { image: "image", audio: "audio", document: "file" };

// Messenger (Attachment Upload API): POST /me/message_attachments con el token de la pagina.
// Para Instagram se usa el mismo camino con el token de la pagina vinculada: NO VERIFICADO contra Meta real.
export async function uploadMessagingAttachment(input: { token: string; kind: OutboundMediaKind; bytes: Uint8Array; mimeType: string; filename: string }) {
  const form = new FormData();
  form.set("message", JSON.stringify({ attachment: { type: MESSAGING_ATTACHMENT_TYPE[input.kind], payload: { is_reusable: true } } }));
  form.set("filedata", fileBlob(input.bytes, input.mimeType), input.filename);
  const data = await graphUpload<{ attachment_id?: string }>("me/message_attachments", input.token, form);
  if (!data.attachment_id) throw new MetaGraphError("Meta no devolvio el id del adjunto subido.", null, null);
  return data.attachment_id;
}

export async function sendMessagingAttachment(input: { token: string; recipientId: string; kind: OutboundMediaKind; attachmentId: string; messenger: boolean }) {
  const data = await graphRequest<{ message_id?: string }>("me/messages", {
    token: input.token,
    method: "POST",
    body: {
      recipient: { id: input.recipientId },
      ...(input.messenger ? { messaging_type: "RESPONSE" } : {}),
      message: { attachment: { type: MESSAGING_ATTACHMENT_TYPE[input.kind], payload: { attachment_id: input.attachmentId } } },
    },
  });
  return data.message_id ?? null;
}

// ---------- Paginas de Facebook e Instagram (Facebook Login for Business) ----------

export type GraphPage = {
  id: string;
  name: string;
  accessToken: string;
  instagram: { id: string; username: string | null } | null;
};

// GET /me/accounts con el token de usuario: paginas que administra y su cuenta profesional de Instagram.
export async function listUserPages(userToken: string): Promise<GraphPage[]> {
  const data = await graphRequest<{
    data?: Array<{ id?: string; name?: string; access_token?: string; instagram_business_account?: { id?: string; username?: string } }>;
  }>("me/accounts", { token: userToken, query: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" } });
  return (data.data ?? [])
    .filter((item) => item.id && /^\d{1,32}$/.test(item.id) && item.access_token)
    .map((item) => ({
      id: item.id as string,
      name: item.name?.trim() || "Pagina sin nombre",
      accessToken: item.access_token as string,
      instagram:
        item.instagram_business_account?.id && /^\d{1,32}$/.test(item.instagram_business_account.id)
          ? { id: item.instagram_business_account.id, username: item.instagram_business_account.username ?? null }
          : null,
    }));
}

// Suscribe la app a los eventos de mensajeria de la pagina (Messenger y, por la pagina vinculada, Instagram).
// 2.7: leadgen = formularios de Lead Ads (requiere leads_retrieval y pages_manage_ads en la configuracion de login de paginas).
export const PAGE_SUBSCRIBED_FIELDS = "messages,message_deliveries,message_reads,messaging_postbacks,leadgen";

/** 2.7 · Un lead de Lead Ads con el token de la pagina. */
export type GraphLead = {
  id: string;
  created_time?: string;
  form_id?: string;
  ad_id?: string;
  adset_id?: string;
  campaign_id?: string;
  field_data?: Array<{ name?: string; values?: string[] }>;
  custom_disclaimer_responses?: Array<{ checkbox_key?: string; is_checked?: string | boolean }>;
  is_organic?: boolean;
};
export async function fetchLeadgenLead(leadgenId: string, pageToken: string) {
  return graphRequest<GraphLead>(leadgenId, {
    token: pageToken,
    query: { fields: "id,created_time,form_id,ad_id,adset_id,campaign_id,field_data,custom_disclaimer_responses,is_organic" },
  });
}

/** 2.7 · Formularios de Lead Ads de la pagina, con sus preguntas. */
export async function listLeadgenForms(pageId: string, pageToken: string) {
  const data = await graphRequest<{ data?: Array<{ id?: string; name?: string; status?: string; questions?: Array<{ key?: string; label?: string; type?: string }> }> }>(
    `${pageId}/leadgen_forms`,
    { token: pageToken, query: { fields: "id,name,status,questions", limit: "100" } }
  );
  return (data.data ?? [])
    .filter((f) => f.id && /^\d{1,32}$/.test(f.id))
    .map((f) => ({
      id: f.id as string,
      name: f.name?.trim() || "Formulario sin nombre",
      status: f.status ?? "ACTIVE",
      questions: (f.questions ?? []).filter((q) => q.key).map((q) => ({ key: q.key as string, label: q.label?.trim() || (q.key as string), type: q.type ?? "CUSTOM" })),
    }));
}

export async function subscribePage(pageId: string, pageToken: string) {
  const res = await graphRequest<{ success?: boolean }>(`${pageId}/subscribed_apps`, {
    token: pageToken,
    method: "POST",
    query: { subscribed_fields: PAGE_SUBSCRIBED_FIELDS },
  });
  if (res.success !== true) throw new MetaGraphError("Meta no confirmo la suscripcion de la pagina.", null, null);
}

export async function unsubscribePage(pageId: string, pageToken: string) {
  await graphRequest<{ success?: boolean }>(`${pageId}/subscribed_apps`, { token: pageToken, method: "DELETE" });
}

// Messenger e Instagram: envio con el token de la pagina (Send API).
export async function sendMessengerText(input: { token: string; recipientId: string; text: string }) {
  const data = await graphRequest<{ message_id?: string }>("me/messages", {
    token: input.token,
    method: "POST",
    body: { recipient: { id: input.recipientId }, messaging_type: "RESPONSE", message: { text: input.text } },
  });
  return data.message_id ?? null;
}

export async function sendInstagramText(input: { token: string; recipientId: string; text: string }) {
  const data = await graphRequest<{ message_id?: string }>("me/messages", {
    token: input.token,
    method: "POST",
    body: { recipient: { id: input.recipientId }, message: { text: input.text } },
  });
  return data.message_id ?? null;
}

// ---------- Perfil del contacto (Messenger e Instagram no mandan el nombre en el webhook) ----------

export type MetaContactProfile = {
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
};

const PROFILE_TIMEOUT_MS = 2_500;

export async function fetchMessengerProfile(token: string, psid: string): Promise<MetaContactProfile> {
  const data = await graphRequest<{ first_name?: string; last_name?: string; profile_pic?: string }>(psid, {
    token,
    query: { fields: "first_name,last_name,profile_pic" },
    timeoutMs: PROFILE_TIMEOUT_MS,
  });
  const name = `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim();
  return { displayName: name || null, username: null, avatarUrl: data.profile_pic ?? null };
}

export async function fetchInstagramProfile(token: string, igsid: string): Promise<MetaContactProfile> {
  const data = await graphRequest<{ name?: string; username?: string; profile_pic?: string }>(igsid, {
    token,
    query: { fields: "name,username,profile_pic" },
    timeoutMs: PROFILE_TIMEOUT_MS,
  });
  return {
    displayName: data.name?.trim() || (data.username ? `@${data.username}` : null),
    username: data.username ?? null,
    avatarUrl: data.profile_pic ?? null,
  };
}

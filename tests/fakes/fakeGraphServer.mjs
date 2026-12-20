// Servidor falso de Graph API para probar el metodo B sin credenciales reales de Meta.
//
// Imita: GET /vXX/oauth/access_token, GET/POST/DELETE /{waba}/subscribed_apps, GET /{waba}/phone_numbers,
// POST /{phone}/register y POST /{phone}/messages. Uso desde la app (solo fuera de produccion):
//   META_GRAPH_BASE_URL=http://127.0.0.1:4010   (se ignora si NODE_ENV=production)
//
// Codigos de prueba para el canje: FAKE_CODE_A (WABA 1000000000000001, numero 2000000000000001) y
// FAKE_CODE_B (WABA 1000000000000002, numero 2000000000000002). Cada code se puede usar una sola vez.
// Plantillas: GET/POST /{waba}/message_templates (nacen PENDING; POST /__control/approve {name} las aprueba) y
// POST /{phone}/messages con type "template" (solo plantillas APPROVED con la cantidad exacta de variables).
// Control: GET /__control/calls, POST /__control/reset, POST /__control/config {failRegister, failSend, failSubscribe, failPageSubscribe}.
//
// Messenger e Instagram (paginas): codigos FAKE_PAGE_CODE_ONE[_sufijo] (una pagina con Instagram) y FAKE_PAGE_CODE[_sufijo]
// (dos paginas: A con Instagram, B sin). Cada code exacto se usa una vez; el sufijo permite repetir pruebas.
// Imita GET /me/accounts, POST/DELETE /{page}/subscribed_apps, POST /me/messages, POST /me/message_attachments,
// GET /{psid|igsid} (perfil), POST /{phone}/media (subida de WhatsApp) y GET /__cdn/<archivo> (CDN publico de adjuntos).
//
// CLI: node tests/fakes/fakeGraphServer.mjs [puerto] (por defecto 4010; FAKE_APP_SECRET define el secreto).
import { createHmac } from "node:crypto";
import http from "node:http";
import { fileURLToPath } from "node:url";

const WABAS = {
  FAKE_CODE_A: { waba: "1000000000000001", phone: "2000000000000001", display: "+56 9 1111 2222", name: "Clinica Prueba A" },
  FAKE_CODE_B: { waba: "1000000000000002", phone: "2000000000000002", display: "+56 9 3333 4444", name: "Clinica Prueba B" },
};

// Medios de prueba: id -> tipo y tamano declarado (null = Meta no lo declara) y cuerpo.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
export const FAKE_MEDIA = {
  "3000000000000001": { mime: "image/jpeg", size: JPEG.length, body: JPEG },
  "3000000000000002": { mime: "application/pdf", size: 99 * 1024 * 1024, body: Buffer.from("%PDF-1.4") },
  "3000000000000003": { mime: "application/x-msdownload", size: 10, body: Buffer.from("MZ") },
  "3000000000000004": { mime: "image/png", size: null, body: Buffer.alloc(2048, 1) },
};

export const FAKE_PAGES = {
  A: { id: "4000000000000001", name: "Clinica Prueba A", instagram: { id: "5000000000000001", username: "clinica.prueba.a" } },
  B: { id: "4000000000000002", name: "Clinica Prueba B", instagram: null },
};

// 2.7: Lead Ads. Los ids de lead empiezan con 8 y los de formulario con 9.
export const FAKE_LEAD_FORMS = {
  [FAKE_PAGES.A.id]: [
    {
      id: "9000000000000001",
      name: "Evaluación gratis",
      status: "ACTIVE",
      questions: [
        { key: "full_name", label: "Nombre completo", type: "FULL_NAME" },
        { key: "phone_number", label: "Teléfono", type: "PHONE" },
        { key: "email", label: "Correo", type: "EMAIL" },
        { key: "tratamiento_de_interes", label: "¿Qué tratamiento te interesa?", type: "CUSTOM" },
      ],
    },
  ],
};
export const FAKE_LEADS = {
  "8000000000000001": {
    id: "8000000000000001",
    created_time: "2026-12-20T13:00:00+0000",
    form_id: "9000000000000001",
    ad_id: "6100000000000001",
    adset_id: "6200000000000001",
    campaign_id: "6300000000000001",
    field_data: [
      { name: "full_name", values: ["Camila Rojas"] },
      { name: "phone_number", values: ["+56 9 8765 4321"] },
      { name: "email", values: ["Camila.Rojas@example.com"] },
      { name: "tratamiento_de_interes", values: ["Ortodoncia"] },
    ],
    custom_disclaimer_responses: [{ checkbox_key: "acepto", is_checked: "1" }],
  },
  // Mismo telefono que un contacto existente, escrito distinto.
  "8000000000000002": {
    id: "8000000000000002",
    created_time: "2026-12-20T14:00:00+0000",
    form_id: "9000000000000001",
    ad_id: "6100000000000001",
    field_data: [
      { name: "full_name", values: ["Pedro Soto"] },
      { name: "phone_number", values: ["987654322"] },
    ],
    custom_disclaimer_responses: [],
  },
};

export function leadgenPayload({ pageId, leadgenId, formId = "9000000000000001", adId = "6100000000000001", createdTime = Math.floor(Date.now() / 1000) }) {
  return {
    object: "page",
    entry: [{ id: pageId, time: createdTime, changes: [{ field: "leadgen", value: { page_id: pageId, leadgen_id: leadgenId, form_id: formId, ad_id: adId, adgroup_id: "6200000000000001", created_time: createdTime } }] }],
  };
}

export function startFakeGraph({ port = 4010, appId = "123456789", appSecret = "fake-app-secret" } = {}) {
  let state;
  const runId = Date.now().toString(36); // los IDs reales de Meta nunca se repiten entre ejecuciones
  const reset = () => {
    state = { calls: [], usedCodes: new Set(), tokens: new Map(), counter: 0, config: {}, templates: new Map() };
  };
  reset();

  const seedTemplates = () => [
    { id: "t1", name: "recordatorio_cita", status: "APPROVED", category: "UTILITY", language: "es", components: [{ type: "BODY", text: "Hola {{1}}, te recordamos tu cita en {{2}} el {{3}}. Responde este mensaje si necesitas cambiarla." }] },
    { id: "t2", name: "bienvenida_paciente", status: "APPROVED", category: "UTILITY", language: "es", components: [{ type: "BODY", text: "Hola, gracias por escribirnos. Estamos para ayudarte con tu atencion." }] },
    { id: "t3", name: "promo_limpieza", status: "PENDING", category: "MARKETING", language: "es", components: [{ type: "BODY", text: "Esta semana limpieza dental con descuento. Reserva tu hora." }] },
    { id: "t4", name: "oferta_vieja", status: "REJECTED", rejected_reason: "INVALID_FORMAT", category: "MARKETING", language: "es", components: [{ type: "BODY", text: "Oferta {{1}}" }] },
  ];
  const templatesFor = (waba) => {
    if (!state.templates.has(waba)) state.templates.set(waba, seedTemplates());
    return state.templates.get(waba);
  };

  const graphError = (res, status, code, subcode, message) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message, type: "OAuthException", code, error_subcode: subcode } }));
  };
  const json = (res, body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    const contentType = req.headers["content-type"] ?? "";
    let body = null;
    if (contentType.startsWith("multipart/form-data")) {
      // Subidas: solo se registran los nombres de los campos y el tamano.
      body = { multipart: true, fields: Array.from(raw.matchAll(/name="([^"]+)"/g)).map((m) => m[1]), size: raw.length };
    } else if (raw) {
      body = JSON.parse(raw);
    }
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");

    if (url.pathname.startsWith("/__control")) {
      if (url.pathname === "/__control/calls") return json(res, state.calls);
      if (url.pathname === "/__control/reset") return reset(), json(res, { ok: true });
      if (url.pathname === "/__control/approve") {
        for (const list of state.templates.values()) for (const t of list) if (t.name === body?.name) t.status = body?.status ?? "APPROVED";
        return json(res, { ok: true });
      }
      if (url.pathname === "/__control/config") return Object.assign(state.config, body), json(res, state.config);
      return json(res, {}, 404);
    }

    if (url.pathname.startsWith("/__cdn/")) {
      // CDN publico (como fbcdn/cdninstagram): sirve una imagen sin token.
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      return res.end(JPEG);
    }

    if (url.pathname.startsWith("/__media/")) {
      if (!state.tokens.get(bearer)) return graphError(res, 401, 190, null, "Invalid OAuth access token.");
      const media = FAKE_MEDIA[url.pathname.slice("/__media/".length)];
      if (!media) return graphError(res, 404, 100, null, "Media not found.");
      state.calls.push({ method: req.method, path: url.pathname, query: {}, body: null, hasToken: true });
      res.writeHead(200, { "Content-Type": media.mime });
      return res.end(media.body);
    }

    // /vXX/<ruta>
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, "");
    state.calls.push({ method: req.method, path, query: Object.fromEntries(url.searchParams), body, hasToken: Boolean(bearer) });

    if (path === "oauth/access_token" && req.method === "GET") {
      const code = url.searchParams.get("code") ?? "";
      if (url.searchParams.get("client_id") !== appId || url.searchParams.get("client_secret") !== appSecret) {
        return graphError(res, 400, 1, null, "Invalid client credentials.");
      }
      const pageCode = code.match(/^FAKE_PAGE_CODE(_ONE)?(_\w+)?$/);
      if (pageCode) {
        if (state.usedCodes.has(code)) return graphError(res, 400, 100, 36009, "This authorization code has been used.");
        state.usedCodes.add(code);
        const token = `FAKE_USER_TOKEN_${++state.counter}`;
        state.tokens.set(token, { kind: "user", pages: pageCode[1] ? [FAKE_PAGES.A] : [FAKE_PAGES.A, FAKE_PAGES.B] });
        return json(res, { access_token: token, token_type: "bearer", expires_in: 5184000 });
      }
      const entry = WABAS[code];
      if (!entry) return graphError(res, 400, 100, 36007, "This authorization code has expired.");
      if (state.usedCodes.has(code)) return graphError(res, 400, 100, 36009, "This authorization code has been used.");
      state.usedCodes.add(code);
      const token = `FAKE_TOKEN_${code}_${++state.counter}`;
      state.tokens.set(token, entry);
      return json(res, { access_token: token, token_type: "bearer", expires_in: 5184000 });
    }

    const access = state.tokens.get(bearer);
    if (!access) return graphError(res, 401, 190, null, "Invalid OAuth access token.");

    let match;
    // ---------- Paginas (Messenger / Instagram) ----------
    if (access.kind === "user") {
      if (path === "me/accounts" && req.method === "GET") {
        return json(res, {
          data: access.pages.map((page) => {
            const pageToken = `FAKE_PAGE_TOKEN_${page.id}_${++state.counter}`;
            state.tokens.set(pageToken, { kind: "page", page });
            return { id: page.id, name: page.name, access_token: pageToken, ...(page.instagram ? { instagram_business_account: page.instagram } : {}) };
          }),
        });
      }
      return graphError(res, 400, 100, 33, "User token cannot do that.");
    }
    if (access.kind === "page") {
      const page = access.page;
      if ((match = path.match(/^(\d+)\/subscribed_apps$/))) {
        if (match[1] !== page.id) return graphError(res, 400, 100, 33, "Unsupported request.");
        if (state.config.failPageSubscribe) return graphError(res, 400, 200, null, "(#200) Requires pages_manage_metadata permission");
        return json(res, { success: true });
      }
      // 2.7: formularios y leads de Lead Ads (requieren leads_retrieval y pages_manage_ads).
      if ((match = path.match(/^(\d+)\/leadgen_forms$/)) && req.method === "GET") {
        if (match[1] !== page.id) return graphError(res, 400, 100, 33, "Unsupported get request.");
        if (state.config.failLeadsPermission) return graphError(res, 403, 200, null, "(#200) Requires leads_retrieval permission");
        return json(res, { data: FAKE_LEAD_FORMS[page.id] ?? [] });
      }
      if ((match = path.match(/^(8\d+)$/)) && req.method === "GET") {
        if (state.config.failLeadsPermission) return graphError(res, 403, 200, null, "(#200) Requires leads_retrieval permission");
        const lead = FAKE_LEADS[match[1]];
        if (!lead || !(FAKE_LEAD_FORMS[page.id] ?? []).some((f) => f.id === lead.form_id)) return graphError(res, 400, 100, 33, "Lead not found.");
        return json(res, lead);
      }
      if (path === "me/message_attachments" && req.method === "POST") {
        if (!body?.multipart || !body.fields.includes("filedata")) return graphError(res, 400, 100, null, "Missing filedata.");
        return json(res, { attachment_id: `77${String(++state.counter).padStart(8, "0")}` });
      }
      if (path === "me/messages" && req.method === "POST") {
        if (state.config.failSend) return graphError(res, 400, 10, 2018278, "Message sent outside of allowed window");
        const recipient = body?.recipient?.id;
        if (!/^\d+$/.test(recipient ?? "")) return graphError(res, 400, 100, null, "Invalid recipient.");
        if (!body?.message?.text && !body?.message?.attachment) return graphError(res, 400, 100, null, "Empty message.");
        state.lastMessageId = `m_FAKE${runId}_${++state.counter}`;
        return json(res, { recipient_id: recipient, message_id: state.lastMessageId });
      }
      if ((match = path.match(/^(\d+)$/)) && req.method === "GET") {
        // Perfil: los ids que empiezan con 7 son de Instagram; el resto, de Messenger.
        if (match[1].startsWith("7")) return json(res, { name: "Paciente Instagram", username: "paciente.ig", id: match[1] });
        return json(res, { first_name: "Paciente", last_name: "Messenger", id: match[1] });
      }
      return graphError(res, 404, 100, null, `Ruta de pagina no soportada: ${req.method} ${path}`);
    }

    if ((match = path.match(/^(\d+)\/media$/)) && req.method === "POST") {
      if (match[1] !== access.phone) return graphError(res, 400, 100, 33, "Unsupported post request.");
      if (!body?.multipart || !body.fields.includes("file")) return graphError(res, 400, 100, null, "Missing file.");
      return json(res, { id: `3100000000${String(++state.counter).padStart(6, "0")}` });
    }
    // PS12: calidad y límite del número (GET /{phone-number-id}?fields=quality_rating,…).
    if ((match = path.match(/^(\d+)$/)) && req.method === "GET" && match[1] === access.phone) {
      return json(res, { id: access.phone, quality_rating: state.config.quality ?? "GREEN", messaging_limit_tier: state.config.limitTier ?? "TIER_1K", display_phone_number: access.display, verified_name: access.name });
    }
    if ((match = path.match(/^(\d{16})$/)) && req.method === "GET" && FAKE_MEDIA[match[1]]) {
      const media = FAKE_MEDIA[match[1]];
      return json(res, {
        messaging_product: "whatsapp",
        id: match[1],
        mime_type: media.mime,
        ...(media.size === null ? {} : { file_size: media.size }),
        url: `http://127.0.0.1:${server.address().port}/__media/${match[1]}`,
      });
    }
    if ((match = path.match(/^(\d+)\/subscribed_apps$/))) {
      if (match[1] !== access.waba) return graphError(res, 400, 100, 33, "Unsupported get request.");
      if (state.config.failSubscribe) return graphError(res, 400, 200, null, "(#200) Requires whatsapp_business_management permission");
      return json(res, { success: true });
    }
    if ((match = path.match(/^(\d+)\/phone_numbers$/)) && req.method === "GET") {
      if (match[1] !== access.waba) return graphError(res, 400, 100, 33, "Unsupported get request.");
      return json(res, { data: [{ id: access.phone, display_phone_number: access.display, verified_name: access.name }] });
    }
    if ((match = path.match(/^(\d+)\/register$/)) && req.method === "POST") {
      if (match[1] !== access.phone) return graphError(res, 400, 100, 33, "Unsupported post request.");
      if (state.config.failRegister) return graphError(res, 400, 133005, null, "Two step verification PIN Mismatch");
      if (!/^\d{6}$/.test(body?.pin ?? "")) return graphError(res, 400, 100, null, "Invalid pin.");
      return json(res, { success: true });
    }
    if ((match = path.match(/^(\d+)\/message_templates$/))) {
      if (match[1] !== access.waba) return graphError(res, 400, 100, 33, "Unsupported request.");
      const list = templatesFor(access.waba);
      if (req.method === "GET") return json(res, { data: list });
      if (req.method === "POST") {
        if (state.config.failTemplateCreate) return graphError(res, 400, 200, null, "(#200) Requires whatsapp_business_management permission");
        if (!/^[a-z0-9_]{1,512}$/.test(body?.name ?? "")) return graphError(res, 400, 100, null, "Invalid template name.");
        if (list.some((t) => t.name === body.name && t.language === body.language)) {
          return graphError(res, 400, 100, 2388023, "Content in this language already exists.");
        }
        const text = body.components?.find((c) => c.type === "BODY")?.text;
        if (!text) return graphError(res, 400, 100, null, "Body is required.");
        // 2.2: botones de respuesta rapida (a lo mas 3, texto de hasta 25 caracteres).
        const quick = body.components?.find((c) => c.type === "BUTTONS")?.buttons ?? [];
        if (quick.length > 3 || quick.some((q) => q.type !== "QUICK_REPLY" || !q.text || q.text.length > 25)) {
          return graphError(res, 400, 100, 2388040, "Invalid buttons.");
        }
        const created = { id: `t${runId}${++state.counter}`, name: body.name, status: state.config.autoApprove ? "APPROVED" : "PENDING", category: body.category, language: body.language, components: body.components };
        list.push(created);
        return json(res, { id: created.id, status: created.status, category: created.category });
      }
    }
    if ((match = path.match(/^(\d+)\/messages$/)) && req.method === "POST") {
      if (match[1] !== access.phone) return graphError(res, 400, 100, 33, "Unsupported post request.");
      if (state.config.failSend) return graphError(res, 400, 131047, null, "Re-engagement message");
      if (body?.type === "template") {
        const wanted = body.template ?? {};
        const template = templatesFor(access.waba).find((t) => t.name === wanted.name && t.language === wanted.language?.code);
        if (!template || template.status !== "APPROVED") return graphError(res, 400, 132001, null, "Template name does not exist in the translation");
        const expected = new Set((template.components[0].text.match(/\{\{\d+\}\}/g) ?? [])).size;
        const given = wanted.components?.[0]?.parameters?.length ?? 0;
        if (expected !== given) return graphError(res, 400, 132000, null, "Number of parameters does not match the expected number of params");
        // Cada boton de respuesta rapida enviado debe existir en la plantilla aprobada.
        const templateButtons = template.components.find((c) => c.type === "BUTTONS")?.buttons ?? [];
        const sentButtons = (wanted.components ?? []).filter((c) => c.type === "button");
        if (sentButtons.some((c) => c.sub_type !== "quick_reply" || !templateButtons[Number(c.index)] || !c.parameters?.[0]?.payload)) {
          return graphError(res, 400, 131008, null, "Button parameter mismatch.");
        }
      }
      if (body?.type && !["text", "template", "image", "audio", "document"].includes(body.type)) return graphError(res, 400, 100, null, "Unsupported type.");
      if (["image", "audio", "document"].includes(body?.type) && !body[body.type]?.id) return graphError(res, 400, 100, null, "Media id required.");
      state.lastMessageId = `wamid.FAKE${runId}_${++state.counter}`;
      return json(res, {
        messaging_product: "whatsapp",
        contacts: [{ input: body?.to, wa_id: body?.to }],
        messages: [{ id: state.lastMessageId }],
      });
    }
    return graphError(res, 404, 100, null, `Ruta no soportada por el servidor falso: ${req.method} ${path}`);
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        appId,
        appSecret,
        state: () => state,
        close: () => new Promise((done) => server.close(done)),
      })
    );
  });
}

// Firma un webhook como lo hace Meta (X-Hub-Signature-256) y lo envia a la app.
export async function sendSignedWebhook(appUrl, payload, appSecret, extraHeaders = {}) {
  const raw = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", appSecret).update(raw, "utf8").digest("hex")}`;
  return fetch(`${appUrl}/api/webhooks/meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature, ...extraHeaders },
    body: raw,
  });
}

export function whatsappMessagePayload({ wabaId, phoneNumberId, from, text, id, timestamp = Math.floor(Date.now() / 1000), buttonPayload }) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: wabaId,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "56911112222", phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: "Paciente Demo" }, wa_id: from }],
              // Con buttonPayload: el paciente apreto un boton de respuesta rapida de una plantilla.
              messages: [
                buttonPayload
                  ? { from, id, timestamp: String(timestamp), type: "button", button: { text, payload: buttonPayload } }
                  : { from, id, timestamp: String(timestamp), type: "text", text: { body: text } },
              ],
            },
          },
        ],
      },
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 4010);
  const fake = await startFakeGraph({
    port,
    appId: process.env.FAKE_APP_ID ?? "123456789",
    appSecret: process.env.FAKE_APP_SECRET ?? "fake-app-secret",
  });
  console.log(`Graph falso escuchando en ${fake.url} (codigos: FAKE_CODE_A, FAKE_CODE_B)`);
}

// Webhook de Messenger o Instagram (object "page" | "instagram") con un mensaje de texto o un adjunto.
export function messagingPayload({ object, accountId, senderId, mid, text, attachmentUrl, timestamp = Date.now() }) {
  const message = { mid, ...(text ? { text } : {}), ...(attachmentUrl ? { attachments: [{ type: "image", payload: { url: attachmentUrl } }] } : {}) };
  return { object, entry: [{ id: accountId, time: timestamp, messaging: [{ sender: { id: senderId }, recipient: { id: accountId }, timestamp, message }] }] };
}

export function messagingReceiptPayload({ object, accountId, senderId, kind, mids = [], watermark = Date.now() }) {
  const receipt = kind === "read" ? { watermark, ...(mids[0] ? { mid: mids[0] } : {}) } : { mids, watermark };
  return { object, entry: [{ id: accountId, time: watermark, messaging: [{ sender: { id: senderId }, recipient: { id: accountId }, timestamp: watermark, [kind]: receipt }] }] };
}

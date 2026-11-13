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
// Control: GET /__control/calls, POST /__control/reset, POST /__control/config {failRegister, failSend, failSubscribe}.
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
    const body = raw ? JSON.parse(raw) : null;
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
      }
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

export function whatsappMessagePayload({ wabaId, phoneNumberId, from, text, id, timestamp = Math.floor(Date.now() / 1000) }) {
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
              messages: [{ from, id, timestamp: String(timestamp), type: "text", text: { body: text } }],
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

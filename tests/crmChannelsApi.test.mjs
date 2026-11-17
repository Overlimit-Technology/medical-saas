// Prueba HTTP de Instagram y Messenger en MODO REAL contra el Graph falso (sin Meta real).
//
// 1) Base local sembrada (npm run seed:test). Graph falso: lo levanta esta prueba en 127.0.0.1:4010.
// 2) Servidor (sin CRM_DEMO_MODE), por ejemplo en PowerShell:
//    $env:DATABASE_URL="<base local>"; $env:SESSION_SECRET="<texto largo>"; $env:MAIL_DRY_RUN="1"
//    $env:META_CHAT_STORE="memory"; $env:META_GRAPH_BASE_URL="http://127.0.0.1:4010"
//    $env:META_APP_ID="123456789"; $env:META_APP_SECRET="fake-app-secret"; $env:META_EMBEDDED_SIGNUP_CONFIG_ID="999000111"
//    $env:META_WEBHOOK_VERIFY_TOKEN="verify-token-test"; $env:META_PAGES_LOGIN_CONFIG_ID="888000111"
//    $env:CREDENTIALS_ENCRYPTION_KEY="<32 bytes base64 de prueba>"; npx next dev -p 3032
// 3) npm run test:crm:channels   (BASE_URL por defecto http://localhost:3032)
//
// Escribe solo filas de MetaConnection de las paginas falsas (4000000000000001/2) y las borra al empezar y terminar.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";
import pg from "pg";
import { FAKE_PAGES, messagingPayload, messagingReceiptPayload, sendSignedWebhook, startFakeGraph } from "./fakes/fakeGraphServer.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3032";
const APP_SECRET = "fake-app-secret";
const CENTRO = "seed_cm_clinic_centro";
const NORTE = "seed_cm_clinic_norte";
const RUN = Date.now().toString(36);

function testPassword() {
  if (process.env.TEST_PASSWORD) return process.env.TEST_PASSWORD;
  const header = readFileSync(new URL("../prisma/test-seed-current-month.sql", import.meta.url), "utf8").slice(0, 600);
  return header.match(/seed: (\S+)/)[1];
}

async function login(email, clinicId) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: testPassword() }) });
  assert.equal(res.status, 200, `login ${email}`);
  let cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  const sel = await fetch(`${BASE}/api/clinics/select`, { method: "POST", headers: { "content-type": "application/json", cookie: cookies.join("; ") }, body: JSON.stringify({ clinicId }) });
  assert.equal(sel.status, 200);
  cookies = [...cookies, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])];
  return cookies.join("; ");
}

const call = async (cookie, path, init = {}) => {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(isForm ? {} : { "content-type": "application/json" }), cookie, ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : isForm ? init.body : JSON.stringify(init.body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const cleanup = () =>
  db.query(
    `delete from "MetaConnection" where "linkedPageId" in ($1, $2) or "pageId" in ($1, $2) or ("clinicId" in ($3, $4) and "channel" <> 'WHATSAPP')`,
    [FAKE_PAGES.A.id, FAKE_PAGES.B.id, CENTRO, NORTE]
  );
let fake;
let centro;
let norte;

before(async () => {
  assert.match(process.env.DATABASE_URL ?? "", /@(localhost|127\.0\.0\.1):\d+\//, "solo una base local");
  await db.connect();
  await cleanup();
  fake = await startFakeGraph({ port: 4010, appSecret: APP_SECRET });
  centro = await login("admin.centro.test@medigest.test", CENTRO);
  norte = await login("admin.sede.test@medigest.test", NORTE);
});

after(async () => {
  await cleanup();
  await db.end();
  await fake.close();
});

test("conexion: Instagram con una pagina se conecta directo; Messenger con dos pide elegir", async () => {
  const state = await call(centro, "/api/meta/connection");
  assert.equal(state.status, 200);
  assert.equal(state.data.mode.demo, false);
  assert.ok(state.data.pagesLogin, "META_PAGES_LOGIN_CONFIG_ID configurado");

  const ig = await call(centro, "/api/meta/pages/complete", { method: "POST", body: { channel: "INSTAGRAM", code: `FAKE_PAGE_CODE_ONE_${RUN}` } });
  assert.equal(ig.status, 200, JSON.stringify(ig.data));
  assert.equal(ig.data.needsSelection, false);
  assert.equal(ig.data.connection.status, "CONNECTED");
  assert.equal(ig.data.connection.instagramUsername, FAKE_PAGES.A.instagram.username);

  const fb = await call(centro, "/api/meta/pages/complete", { method: "POST", body: { channel: "MESSENGER", code: `FAKE_PAGE_CODE_${RUN}` } });
  assert.equal(fb.status, 200, JSON.stringify(fb.data));
  assert.equal(fb.data.needsSelection, true);
  assert.deepEqual(fb.data.pages.map((p) => p.id), [FAKE_PAGES.A.id, FAKE_PAGES.B.id]);
  const chosen = await call(centro, "/api/meta/pages/select", { method: "POST", body: { connectionId: fb.data.connection.id, pageId: FAKE_PAGES.A.id } });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
  assert.equal(chosen.data.connection.pageId, FAKE_PAGES.A.id);

  // El token queda cifrado en la base (nunca en claro).
  const { rows } = await db.query(`select "accessTokenEnc" from "MetaConnection" where "linkedPageId" = $1`, [FAKE_PAGES.A.id]);
  assert.equal(rows.length, 2);
  for (const row of rows) assert.match(row.accessTokenEnc, /^enc:v2:/);

  // Otra sede no puede conectar la misma pagina.
  const steal = await call(norte, "/api/meta/pages/complete", { method: "POST", body: { channel: "MESSENGER", code: `FAKE_PAGE_CODE_ONE_N${RUN}` } });
  assert.equal(steal.status, 409);
});

test("entrada por webhook firmado, respuesta y acuses de Messenger; Instagram con foto", async () => {
  const psid = "6100000000000099";
  const igsid = "7100000000000099";
  const fbIn = await sendSignedWebhook(BASE, messagingPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: psid, mid: `m_${RUN}_1`, text: "Hola, ¿tienen hora?" }), APP_SECRET);
  assert.equal(fbIn.status, 200);
  const igIn = await sendSignedWebhook(BASE, messagingPayload({ object: "instagram", accountId: FAKE_PAGES.A.instagram.id, senderId: igsid, mid: `ig_${RUN}_1`, attachmentUrl: `${fake.url}/__cdn/foto.jpg` }), APP_SECRET);
  assert.equal(igIn.status, 200);

  const list = await call(centro, "/api/chat-meta/conversations");
  const fbConv = list.data.items.find((i) => i.channel === "MESSENGER" && i.contact.externalUserId === psid);
  const igConv = list.data.items.find((i) => i.channel === "INSTAGRAM" && i.contact.externalUserId === igsid);
  assert.ok(fbConv && igConv);
  assert.equal(fbConv.contact.displayName, "Paciente Messenger", "perfil consultado con el token de la pagina");
  assert.equal(igConv.contact.username, "paciente.ig");
  // Aislamiento: la otra sede no ve estas conversaciones.
  const other = await call(norte, "/api/chat-meta/conversations");
  assert.equal(other.data.items.some((i) => i.contact.externalUserId === psid), false);

  const igMessages = await call(centro, `/api/chat-meta/conversations/${igConv.id}`);
  const photo = igMessages.data.items.find((m) => m.attachments.length);
  const media = await fetch(`${BASE}/api/chat-meta/media?messageId=${photo.id}&index=0`, { headers: { cookie: centro } });
  assert.equal(media.status, 200);
  assert.equal(media.headers.get("content-type"), "image/jpeg");

  const reply = await call(centro, "/api/chat-meta/messages", { method: "POST", body: { conversationId: fbConv.id, text: "Sí, el lunes a las 10:00", clientMessageId: `fb-${RUN}-001` } });
  assert.equal(reply.status, 201, JSON.stringify(reply.data));
  const sendCall = fake.state().calls.filter((c) => c.path === "me/messages").at(-1);
  assert.equal(sendCall.body.recipient.id, psid);
  assert.equal(sendCall.body.messaging_type, "RESPONSE");

  const form = new FormData();
  form.set("conversationId", fbConv.id);
  form.set("file", new File([Buffer.from("%PDF-1.4 orden")], "orden.pdf", { type: "application/pdf" }));
  const file = await call(centro, "/api/chat-meta/messages/media", { method: "POST", body: form });
  assert.equal(file.status, 201, JSON.stringify(file.data));
  assert.ok(fake.state().calls.some((c) => c.path === "me/message_attachments"));

  const mid = fake.state().lastMessageId;
  const delivered = await sendSignedWebhook(BASE, messagingReceiptPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: psid, kind: "read", watermark: Date.now() + 1000 }), APP_SECRET);
  assert.equal(delivered.status, 200);
  const after = await call(centro, `/api/chat-meta/conversations/${fbConv.id}`);
  const outbound = after.data.items.filter((m) => m.direction === "OUTBOUND");
  assert.ok(outbound.length >= 2 && outbound.every((m) => m.status === "READ"), JSON.stringify(outbound.map((m) => m.status)));
  assert.ok(mid);

  // Instagram no acepta PDF: se rechaza antes de llamar a Meta.
  const pdf = new FormData();
  pdf.set("conversationId", igConv.id);
  pdf.set("file", new File([Buffer.from("%PDF-1.4")], "a.pdf", { type: "application/pdf" }));
  assert.equal((await call(centro, "/api/chat-meta/messages/media", { method: "POST", body: pdf })).status, 415);
});

test("desconectar Messenger mantiene suscrita la pagina mientras Instagram la use", async () => {
  const state = await call(centro, "/api/meta/connection");
  const fb = state.data.connections.find((c) => c.channel === "MESSENGER" && c.status === "CONNECTED");
  const ig = state.data.connections.find((c) => c.channel === "INSTAGRAM" && c.status === "CONNECTED");
  const before = fake.state().calls.filter((c) => c.method === "DELETE").length;
  assert.equal((await call(centro, "/api/meta/disconnect", { method: "POST", body: { connectionId: fb.id } })).status, 200);
  assert.equal(fake.state().calls.filter((c) => c.method === "DELETE").length, before, "Instagram sigue usando la pagina");
  assert.equal((await call(centro, "/api/meta/disconnect", { method: "POST", body: { connectionId: ig.id } })).status, 200);
  assert.equal(fake.state().calls.filter((c) => c.method === "DELETE" && c.path === `${FAKE_PAGES.A.id}/subscribed_apps`).length, before + 1);
  // Desconectado: un mensaje nuevo de esa pagina se ignora.
  const ignored = await sendSignedWebhook(BASE, messagingPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: "6100000000000098", mid: `m_${RUN}_x`, text: "hola" }), APP_SECRET);
  assert.equal((await ignored.json()).ignored, 1);
});

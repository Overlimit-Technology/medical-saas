// Prueba HTTP del metodo B contra un servidor local y un Graph API falso (sin Meta real).
//
// 1) Graph falso:   lo levanta esta misma prueba en 127.0.0.1:4010.
// 2) Servidor app:  (con la base local sembrada: npm run seed:test)
//    MAIL_DRY_RUN=1 META_CHAT_STORE=memory META_GRAPH_BASE_URL=http://127.0.0.1:4010 \
//    META_APP_ID=123456789 META_APP_SECRET=fake-app-secret META_EMBEDDED_SIGNUP_CONFIG_ID=999000111 \
//    META_WEBHOOK_VERIFY_TOKEN=verify-token-test npx next dev -p 3024
// 3) npm run test:meta:api   (BASE_URL por defecto http://localhost:3024)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";
import dotenv from "dotenv";
import pg from "pg";
import { sendSignedWebhook, startFakeGraph, whatsappMessagePayload } from "./fakes/fakeGraphServer.mjs";

dotenv.config();
const BASE = process.env.BASE_URL ?? "http://localhost:3024";
const APP_SECRET = "fake-app-secret";
const CENTRO = "seed_cm_clinic_centro";
const NORTE = "seed_cm_clinic_norte";
const RUN = Date.now();
const WABA_A = "1000000000000001";
const PHONE_A = "2000000000000001";

// La clave de las cuentas de prueba vive en el encabezado del seed; no se repite aqui.
function testPassword() {
  if (process.env.TEST_PASSWORD) return process.env.TEST_PASSWORD;
  const header = readFileSync(new URL("../prisma/test-seed-current-month.sql", import.meta.url), "utf8").slice(0, 600);
  return header.match(/seed: (\S+)/)[1];
}

async function login(email, clinicId) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: testPassword() }),
  });
  assert.equal(res.status, 200, `login ${email}`);
  let cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  if (clinicId) {
    const sel = await fetch(`${BASE}/api/clinics/select`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookies.join("; ") },
      body: JSON.stringify({ clinicId }),
    });
    assert.equal(sel.status, 200, `select ${clinicId}`);
    cookies = [...cookies, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])];
  }
  return cookies.join("; ");
}

const call = (cookie, path, init = {}) =>
  fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    redirect: "manual",
  });
const complete = (cookie, body) => call(cookie, "/api/meta/embedded-signup/complete", { method: "POST", body });

let fake;
let centro;
let norte;
let doctor;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });

before(async () => {
  assert.match(process.env.DATABASE_URL ?? "", /@localhost:5432\/medigest_superadmin/, "solo la base local");
  await db.connect();
  fake = await startFakeGraph({ port: 4010, appId: "123456789", appSecret: APP_SECRET });
  centro = await login("admin.centro.test@medigest.test", CENTRO);
  norte = await login("admin.sede.test@medigest.test", NORTE);
  doctor = await login("doctor.general.seed@medigest.test", CENTRO);
  // Estado limpio: sin conexiones de pruebas anteriores.
  await db.query(`delete from "MetaConnection" where "phoneNumberId" in ($1, $2)`, [PHONE_A, "2000000000000002"]);
});

after(async () => {
  await db.query(`delete from "MetaConnection" where "phoneNumberId" in ($1, $2)`, [PHONE_A, "2000000000000002"]);
  await db.end();
  await fake.close();
});

test("sin sesion: 401 en todas las rutas de Meta", async () => {
  assert.equal((await call(null, "/api/meta/connection")).status, 401);
  assert.equal((await complete(null, { code: "x".repeat(10), wabaId: WABA_A, phoneNumberId: PHONE_A })).status, 401);
  assert.equal((await call(null, "/api/meta/disconnect", { method: "POST", body: {} })).status, 401);
  assert.equal((await call(null, "/api/chat-meta/conversations")).status, 401);
});

test("usuario no ADMIN: 403", async () => {
  assert.equal((await call(doctor, "/api/meta/connection")).status, 403);
  assert.equal((await complete(doctor, { code: "FAKE_CODE_A", wabaId: WABA_A, phoneNumberId: PHONE_A })).status, 403);
});

test("estado inicial: configurado, sin conexiones y sin secretos en la respuesta", async () => {
  const res = await call(centro, "/api/meta/connection");
  assert.equal(res.status, 200);
  const text = await res.text();
  const body = JSON.parse(text);
  assert.equal(body.configured, true);
  assert.equal(body.embeddedSignup.appId, "123456789");
  assert.deepEqual(body.connections, []);
  assert.equal(text.includes(APP_SECRET), false);
});

test("validacion: ids no numericos y code vacio: 400", async () => {
  assert.equal((await complete(centro, { code: "FAKE_CODE_A", wabaId: "abc", phoneNumberId: PHONE_A })).status, 400);
  assert.equal((await complete(centro, { code: "FAKE_CODE_A", wabaId: WABA_A, phoneNumberId: "1 OR 1=1" })).status, 400);
  assert.equal((await complete(centro, { code: "", wabaId: WABA_A, phoneNumberId: PHONE_A })).status, 400);
});

test("code invalido o vencido: 400 con mensaje util y sin conexion creada", async () => {
  const res = await complete(centro, { code: "CODIGO_VENCIDO_123", wabaId: WABA_A, phoneNumberId: PHONE_A });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /expiro/);
  const rows = await db.query(`select 1 from "MetaConnection" where "phoneNumberId" = $1`, [PHONE_A]);
  assert.equal(rows.rowCount, 0);
});

test("Embedded Signup completo: CONNECTED, suscribe, registra y no expone el token", async () => {
  const res = await complete(centro, { code: "FAKE_CODE_A", wabaId: WABA_A, phoneNumberId: PHONE_A, businessId: "3000000000000001" });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  const body = JSON.parse(text);
  assert.equal(body.connection.status, "CONNECTED");
  assert.equal(body.connection.displayPhoneNumber, "+56 9 1111 2222");
  assert.equal(body.connection.webhookSubscribed, true);
  assert.equal(body.connection.numberRegistered, true);
  assert.equal(text.includes("FAKE_TOKEN"), false);

  const paths = fake.state().calls.map((c) => `${c.method} ${c.path}`);
  assert.ok(paths.includes("GET oauth/access_token"));
  assert.ok(paths.includes(`POST ${WABA_A}/subscribed_apps`));
  assert.ok(paths.includes(`POST ${PHONE_A}/register`));

  // El token queda cifrado en la base.
  const row = (await db.query(`select "accessTokenEnc", "clinicId" from "MetaConnection" where "phoneNumberId" = $1`, [PHONE_A])).rows[0];
  assert.equal(row.clinicId, CENTRO);
  assert.match(row.accessTokenEnc, /^enc:v2:/);
  assert.equal(row.accessTokenEnc.includes("FAKE_TOKEN"), false);
});

test("idempotente: repetir el flujo no vuelve a canjear el code", async () => {
  const before = fake.state().calls.filter((c) => c.path === "oauth/access_token").length;
  const res = await complete(centro, { code: "FAKE_CODE_A", wabaId: WABA_A, phoneNumberId: PHONE_A });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).alreadyConnected, true);
  assert.equal(fake.state().calls.filter((c) => c.path === "oauth/access_token").length, before);
});

test("aislamiento: el admin de otra sede no ve la conexion ni puede reclamar el numero", async () => {
  const list = await (await call(norte, "/api/meta/connection")).json();
  assert.deepEqual(list.connections, []);

  const claim = await complete(norte, { code: "FAKE_CODE_B", wabaId: "1000000000000002", phoneNumberId: PHONE_A });
  assert.equal(claim.status, 409);

  // Ids que el token no respalda (numero que no pertenece al WABA autorizado): 403.
  const forged = await complete(norte, { code: "FAKE_CODE_B", wabaId: "1000000000000002", phoneNumberId: "2000000000000099" });
  assert.equal(forged.status, 403);

  assert.equal((await call(norte, "/api/meta/disconnect", { method: "POST", body: {} })).status, 404);
});

test("webhook GET: verificacion con token correcto y 403 con uno incorrecto", async () => {
  const ok = await fetch(`${BASE}/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-token-test&hub.challenge=12345`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "12345");
  for (const path of ["/api/webhooks/meta", "/api/webhooks/meta/whatsapp", "/api/webhooks/meta/instagram"]) {
    const bad = await fetch(`${BASE}${path}?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1`);
    assert.equal(bad.status, 403, path);
  }
  const legacy = await fetch(`${BASE}/api/webhooks/meta/whatsapp?hub.mode=subscribe&hub.verify_token=verify-token-test&hub.challenge=777`);
  assert.equal(await legacy.text(), "777");
});

test("webhook POST: firma invalida o ausente: 401 y cuerpo demasiado grande: 413", async () => {
  const payload = whatsappMessagePayload({ wabaId: WABA_A, phoneNumberId: PHONE_A, from: "56990000001", text: "x", id: "wamid.SIGBAD" });
  const bad = await sendSignedWebhook(BASE, payload, "otro-secreto");
  assert.equal(bad.status, 401);
  const none = await fetch(`${BASE}/api/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  assert.equal(none.status, 401);
  const big = await fetch(`${BASE}/api/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(3 * 1024 * 1024 + 10) });
  assert.equal(big.status, 413);
});

test("webhook: evento de numero desconocido responde 200 y no escribe", async () => {
  const before = await (await call(centro, "/api/chat-meta/conversations")).json();
  const res = await sendSignedWebhook(BASE, whatsappMessagePayload({ wabaId: "1000000000000777", phoneNumberId: "2000000000000777", from: "56990000002", text: "intruso", id: "wamid.UNKNOWN1" }), APP_SECRET);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ignored, 1);
  assert.equal(body.ingested, 0);
  const after = await (await call(centro, "/api/chat-meta/conversations")).json();
  assert.equal(after.items.length, before.items.length);
});

let conversationId;

test("webhook: mensaje del numero conectado llega solo a su sede; reintento no duplica", async () => {
  const payload = whatsappMessagePayload({ wabaId: WABA_A, phoneNumberId: PHONE_A, from: "56990000001", text: "Hola, quiero una hora", id: `wamid.IN${RUN}` });
  const first = await sendSignedWebhook(BASE, payload, APP_SECRET);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).ingested, 1);
  const retry = await (await sendSignedWebhook(BASE, payload, APP_SECRET)).json();
  assert.equal(retry.duplicates, 1);

  const list = await (await call(centro, "/api/chat-meta/conversations")).json();
  const conv = list.items.find((c) => c.contact.externalUserId === "56990000001");
  assert.ok(conv, "la sede Centro ve la conversacion");
  assert.ok(conv.unreadCount >= 1);
  assert.ok(new Date(conv.windowExpiresAt).getTime() > Date.now() + 23 * 3600 * 1000);
  conversationId = conv.id;

  const otherList = await (await call(norte, "/api/chat-meta/conversations")).json();
  assert.equal(otherList.items.some((c) => c.contact.externalUserId === "56990000001"), false);
});

test("respuesta: sale con el token y numero de la sede y es idempotente por clientMessageId", async () => {
  const send = () =>
    call(centro, "/api/chat-meta/messages", { method: "POST", body: { conversationId, text: "Le agendamos manana", clientMessageId: `11111111-aaaa-${RUN}` } });
  const first = await send();
  const firstBody = await first.json();
  assert.equal(first.status, 201, JSON.stringify(firstBody));
  assert.equal(firstBody.item.status, "SENT");

  const again = await (await send()).json();
  assert.equal(again.item.id, firstBody.item.id);
  const sends = fake.state().calls.filter((c) => c.path === `${PHONE_A}/messages`);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].hasToken, true);
  assert.equal(sends[0].body.to, "56990000001");

  // Un estado "read" del webhook actualiza el mensaje.
  const wamid = fake.state().lastMessageId;
  const status = {
    object: "whatsapp_business_account",
    entry: [{ id: WABA_A, changes: [{ field: "messages", value: { metadata: { phone_number_id: PHONE_A }, statuses: [{ id: wamid, status: "read" }] } }] }],
  };
  assert.equal((await sendSignedWebhook(BASE, status, APP_SECRET)).status, 200);
  const msgs = await (await call(centro, `/api/chat-meta/messages?conversationId=${conversationId}`)).json();
  assert.equal(msgs.items.find((m) => m.id === firstBody.item.id).status, "READ");
});

test("otra sede no puede leer ni responder la conversacion", async () => {
  const read = await call(norte, `/api/chat-meta/messages?conversationId=${conversationId}`);
  assert.equal(read.status, 400);
  const send = await call(norte, "/api/chat-meta/messages", { method: "POST", body: { conversationId, text: "intento" } });
  assert.equal(send.status, 400);
});

test("desconectar: desuscribe, borra el token y los eventos dejan de llegar; queda auditoria", async () => {
  const res = await call(centro, "/api/meta/disconnect", { method: "POST", body: {} });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.connection.status, "DISCONNECTED");
  assert.ok(fake.state().calls.some((c) => c.method === "DELETE" && c.path === `${WABA_A}/subscribed_apps`));

  const row = (await db.query(`select "accessTokenEnc", "twoStepPinEnc" from "MetaConnection" where "phoneNumberId" = $1`, [PHONE_A])).rows[0];
  assert.equal(row.accessTokenEnc, null);
  assert.equal(row.twoStepPinEnc, null);

  const after = await (await sendSignedWebhook(BASE, whatsappMessagePayload({ wabaId: WABA_A, phoneNumberId: PHONE_A, from: "56990000001", text: "ya desconectado", id: `wamid.IN${RUN}b` }), APP_SECRET)).json();
  assert.equal(after.ignored, 1);

  const audit = await db.query(`select event from "AuditLog" where event in ('META_CONNECT','META_DISCONNECT') and detail like $1`, [`%${PHONE_A}%`]);
  const events = audit.rows.map((r) => r.event);
  assert.ok(events.includes("META_CONNECT") && events.includes("META_DISCONNECT"));
});

test("reconexion tras desconectar y envio con ventana cerrada: falla con mensaje claro", async () => {
  fake.state().usedCodes.clear();
  const res = await complete(centro, { code: "FAKE_CODE_A", wabaId: WABA_A, phoneNumberId: PHONE_A });
  assert.equal(res.status, 200);
  // Se envejece el ultimo mensaje entrante en el almacen de pruebas: no hay API, se usa un webhook con fecha antigua.
  const old = whatsappMessagePayload({ wabaId: WABA_A, phoneNumberId: PHONE_A, from: "56990000009", text: "mensaje viejo", id: `wamid.OLD${RUN}`, timestamp: Math.floor(Date.now() / 1000) - 3 * 24 * 3600 });
  await sendSignedWebhook(BASE, old, APP_SECRET);
  const list = await (await call(centro, "/api/chat-meta/conversations")).json();
  const conv = list.items.find((c) => c.contact.externalUserId === "56990000009");
  assert.ok(new Date(conv.windowExpiresAt).getTime() < Date.now());
  const send = await call(centro, "/api/chat-meta/messages", { method: "POST", body: { conversationId: conv.id, text: "tarde" } });
  assert.equal(send.status, 400);
  assert.match((await send.json()).error, /24 horas/);
});

// ---------- Eliminacion de datos ----------

import { createHmac } from "node:crypto";
const signedRequest = (payload, secret) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${createHmac("sha256", secret).update(body, "utf8").digest("base64url")}.${body}`;
};
const postDeletion = (signed) =>
  fetch(`${BASE}/api/meta/data-deletion`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ signed_request: signed }).toString(),
  });

test("eliminacion de datos: pagina publica, callback firmado registra y devuelve codigo", async () => {
  const page = await fetch(`${BASE}/eliminacion-de-datos`, { redirect: "manual" });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Eliminaci/);

  const res = await postDeletion(signedRequest({ algorithm: "HMAC-SHA256", user_id: `9${RUN}`.slice(0, 15) }, APP_SECRET));
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.match(body.confirmation_code, /^[0-9A-F]{16}$/);
  assert.ok(body.url.endsWith(`/eliminacion-de-datos?codigo=${body.confirmation_code}`));

  const status = await (await fetch(body.url)).text();
  assert.match(status, new RegExp(body.confirmation_code));
  const audit = await db.query(`select 1 from "AuditLog" where event = 'META_DATA_DELETION_REQUEST' and detail like $1`, [`code=${body.confirmation_code};%`]);
  assert.equal(audit.rowCount, 1);
  await db.query(`delete from "AuditLog" where event = 'META_DATA_DELETION_REQUEST' and detail like $1`, [`code=${body.confirmation_code};%`]);
});

test("eliminacion de datos: firma invalida o ausente: 400 y no se registra nada", async () => {
  const before = (await db.query(`select count(*)::int n from "AuditLog" where event = 'META_DATA_DELETION_REQUEST'`)).rows[0].n;
  assert.equal((await postDeletion(signedRequest({ algorithm: "HMAC-SHA256", user_id: "123" }, "otro-secreto"))).status, 400);
  assert.equal((await postDeletion("")).status, 400);
  const after = (await db.query(`select count(*)::int n from "AuditLog" where event = 'META_DATA_DELETION_REQUEST'`)).rows[0].n;
  assert.equal(after, before);
  const unknown = await fetch(`${BASE}/eliminacion-de-datos?codigo=ABCDEF0123456789`);
  assert.match(await unknown.text(), /No encontramos/);
});

// ---------- Plantillas de WhatsApp ----------

test("plantillas: lista solo para ADMIN/CHAT_META, sin sesion 401 y el doctor 403", async () => {
  assert.equal((await call(null, "/api/chat-meta/templates")).status, 401);
  assert.equal((await call(doctor, "/api/chat-meta/templates")).status, 403);
  const res = await call(centro, "/api/chat-meta/templates");
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  const names = body.items.map((t) => t.name);
  assert.ok(names.includes("recordatorio_cita") && names.includes("promo_limpieza"));
  const rec = body.items.find((t) => t.name === "recordatorio_cita");
  assert.equal(rec.status, "APPROVED");
  assert.equal(rec.variableCount, 3);
  assert.equal(body.items.find((t) => t.name === "oferta_vieja").rejectedReason, "INVALID_FORMAT");
  // Aislamiento: la otra sede no tiene WhatsApp conectado.
  const other = await call(norte, "/api/chat-meta/templates");
  assert.equal(other.status, 409);
});

test("plantillas: crear es solo ADMIN, valida el formato y nace en revision", async () => {
  const name = `prueba_${RUN}`;
  const secretary = await login("secretaria.centro.seed@medigest.test", CENTRO);
  assert.equal((await call(secretary, "/api/chat-meta/templates")).status, 200);
  const denied = await call(secretary, "/api/chat-meta/templates", { method: "POST", body: { name, category: "UTILITY", language: "es", body: "Hola mundo" } });
  assert.equal(denied.status, 403);

  const bad = [
    { name: "Con Mayusculas", category: "UTILITY", language: "es", body: "Hola" },
    { name, category: "UTILITY", language: "es", body: "{{1}} hola", examples: ["Ana"] },
    { name, category: "UTILITY", language: "es", body: "Hola {{1}} y {{3}} listo", examples: ["a", "b"] },
    { name, category: "UTILITY", language: "es", body: "Hola {{1}} que tal", examples: [] },
    { name, category: "OTRA", language: "es", body: "Hola" },
    { name, category: "UTILITY", language: "en", body: "Hola" },
  ];
  for (const payload of bad) {
    const res = await call(centro, "/api/chat-meta/templates", { method: "POST", body: payload });
    assert.equal(res.status, 400, JSON.stringify(payload));
  }
  assert.equal(fake.state().calls.some((c) => c.method === "POST" && c.path.endsWith("/message_templates")), false);

  const ok = await call(centro, "/api/chat-meta/templates", { method: "POST", body: { name, category: "UTILITY", language: "es", body: "Hola {{1}}, tu control es el {{2}}.", examples: ["Ana", "lunes 10:00"] } });
  const created = await ok.json();
  assert.equal(ok.status, 201, JSON.stringify(created));
  assert.equal(created.template.status, "PENDING");
  const sent = fake.state().calls.find((c) => c.method === "POST" && c.path.endsWith("/message_templates"));
  assert.deepEqual(sent.body.components[0].example, { body_text: [["Ana", "lunes 10:00"]] });

  const dup = await call(centro, "/api/chat-meta/templates", { method: "POST", body: { name, category: "UTILITY", language: "es", body: "Hola de nuevo" } });
  assert.equal(dup.status, 400);
  assert.match((await dup.json()).error, /Ya existe/);

  const audit = await db.query(`select 1 from "AuditLog" where event = 'META_TEMPLATE_CREATE' and detail like $1`, [`%plantilla=${name}%`]);
  assert.equal(audit.rowCount, 1);

  // Aparece en la lista como "En revision" y, aprobada por Meta, como aprobada.
  const list = await (await call(centro, "/api/chat-meta/templates?fresh=1")).json();
  assert.equal(list.items.find((t) => t.name === name).status, "PENDING");
  await fetch("http://127.0.0.1:4010/__control/approve", { method: "POST", body: JSON.stringify({ name }) });
  const after = await (await call(centro, "/api/chat-meta/templates?fresh=1")).json();
  assert.equal(after.items.find((t) => t.name === name).status, "APPROVED");
});

test("plantillas: enviar fuera de la ventana de 24 h, validaciones, idempotencia y aislamiento", async () => {
  const list = await (await call(centro, "/api/chat-meta/conversations")).json();
  const conv = list.items.find((c) => c.contact.externalUserId === "56990000009");
  assert.ok(new Date(conv.windowExpiresAt).getTime() < Date.now(), "la ventana debe estar cerrada");
  const url = "/api/chat-meta/templates/send";
  const base = { conversationId: conv.id, templateName: "recordatorio_cita", language: "es" };

  assert.equal((await call(null, url, { method: "POST", body: { ...base, params: ["a", "b", "c"] } })).status, 401);
  assert.equal((await call(doctor, url, { method: "POST", body: { ...base, params: ["a", "b", "c"] } })).status, 403);
  assert.equal((await call(norte, url, { method: "POST", body: { ...base, params: ["a", "b", "c"] } })).status, 400);

  // Plantilla en revision o inexistente: no se envia.
  const pending = await call(centro, url, { method: "POST", body: { ...base, templateName: "promo_limpieza", params: [] } });
  assert.equal(pending.status, 409);
  const missing = await call(centro, url, { method: "POST", body: { ...base, templateName: "no_existe", params: [] } });
  assert.equal(missing.status, 404);
  // Variables incompletas.
  const few = await call(centro, url, { method: "POST", body: { ...base, params: ["Ana", "Sede Centro"] } });
  assert.equal(few.status, 400);
  assert.match((await few.json()).error, /3 variables/);
  assert.equal(fake.state().calls.some((c) => c.body?.type === "template"), false);

  const payload = { ...base, params: ["Ana", "Sede Centro", "lunes\n10:00"], clientMessageId: `tpl-${RUN}-aaaa` };
  const res = await call(centro, url, { method: "POST", body: payload });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.equal(body.item.status, "SENT");
  assert.equal(body.item.templateName, "recordatorio_cita");
  assert.match(body.item.text, /^Hola Ana, te recordamos tu cita en Sede Centro el lunes 10:00\./);

  const again = await (await call(centro, url, { method: "POST", body: payload })).json();
  assert.equal(again.item.id, body.item.id);
  const sends = fake.state().calls.filter((c) => c.body?.type === "template");
  assert.equal(sends.length, 1);
  assert.equal(sends[0].hasToken, true);
  assert.equal(sends[0].body.to, "56990000009");
  assert.deepEqual(sends[0].body.template.components[0].parameters.map((p) => p.text), ["Ana", "Sede Centro", "lunes 10:00"]);

  const msgs = await (await call(centro, `/api/chat-meta/messages?conversationId=${conv.id}`)).json();
  assert.ok(msgs.items.some((m) => m.id === body.item.id && m.templateName === "recordatorio_cita"));
  const audit = await db.query(`select detail from "AuditLog" where event = 'META_TEMPLATE_SEND' and detail like $1`, [`%conversacion=${conv.id}%`]);
  assert.ok(audit.rowCount >= 1);
  assert.doesNotMatch(audit.rows[0].detail, /56990000009|Ana/, "el registro no guarda telefono ni datos del paciente");
});

// ---------- Medios ----------

const MEDIA_FROM = `5699${String(RUN).slice(-7)}`; // contacto nuevo en cada ejecucion (el almacen de pruebas en memoria persiste)
test("medios: se reciben por webhook, se abren con el token de la sede y respetan tipo, tamano y aislamiento", async () => {
  const mediaMessage = (mediaId, mime, n, extra = {}) => ({
    object: "whatsapp_business_account",
    entry: [{
      id: WABA_A,
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "56911112222", phone_number_id: PHONE_A },
          contacts: [{ profile: { name: "Paciente Medios" }, wa_id: MEDIA_FROM }],
          messages: [{ from: MEDIA_FROM, id: `wamid.MEDIA${RUN}_${n}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: mediaId, mime_type: mime, ...extra } }],
        },
      }],
    }],
  });
  for (const [n, id, mime] of [[1, "3000000000000001", "image/jpeg"], [2, "3000000000000002", "application/pdf"], [3, "3000000000000003", "application/x-msdownload"]]) {
    const res = await sendSignedWebhook(BASE, mediaMessage(id, mime, n, n === 1 ? { caption: "foto" } : {}), APP_SECRET);
    assert.equal(res.status, 200);
  }

  const list = await (await call(centro, "/api/chat-meta/conversations")).json();
  const conv = list.items.find((c) => c.contact.externalUserId === MEDIA_FROM);
  const msgs = (await (await call(centro, `/api/chat-meta/messages?conversationId=${conv.id}`)).json()).items;
  assert.equal(msgs.length, 3);
  assert.deepEqual(msgs[0].attachments.map((a) => a.type), ["image"]);
  assert.match(msgs[0].text, /\[Imagen\] foto/);
  assert.equal(JSON.stringify(msgs).includes("3000000000000001"), false, "la API no expone el id interno del medio");

  const media = (id, cookie = centro, index = 0) => call(cookie, `/api/chat-meta/media?messageId=${id}&index=${index}`);
  const ok = await media(msgs[0].id);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/jpeg");
  assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
  assert.match(ok.headers.get("cache-control"), /no-store/);
  assert.ok((await ok.arrayBuffer()).byteLength > 10);
  assert.ok(fake.state().calls.some((c) => c.path === "/__media/3000000000000001" && c.hasToken));

  assert.equal((await media(msgs[1].id)).status, 413);
  assert.equal((await media(msgs[2].id)).status, 415);
  assert.equal((await media(msgs[0].id, centro, 3)).status, 400);
  assert.equal((await media(msgs[0].id, null)).status, 401);
  assert.equal((await media(msgs[0].id, doctor)).status, 403);
  assert.equal((await media(msgs[0].id, norte)).status, 400);
  assert.equal((await media("no-es-un-id")).status, 400);
});

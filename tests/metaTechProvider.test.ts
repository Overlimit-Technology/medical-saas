// Pruebas unitarias del metodo B (sin Meta real, sin Mongo). Ejecutar: npm run test:meta
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { ObjectId } from "mongodb";
import { InMemoryChatDb } from "../src/server/chat-meta/testing/inMemoryMongo";
import {
  MetaChatService,
  reconcilePendingStatuses,
  setMetaChatDbForTests,
} from "../src/server/chat-meta/MetaChatService";
import { getGraphBaseUrl, getMetaEnvStatus, safeEqual } from "../src/server/chat-meta/metaEnv";
import { friendlyGraphMessage } from "../src/server/chat-meta/metaGraph";
import { asMetaId, whatsappMedia, isValidMetaSignature, parseMetaWebhook, signMetaBody } from "../src/server/chat-meta/metaWebhook";
import { processMetaWebhook } from "../src/server/chat-meta/processMetaWebhook";
import { isValidConfirmationCode, newConfirmationCode, parseSignedRequest } from "../src/server/chat-meta/dataDeletion";
import {
  TemplateValidationError,
  countVariables,
  createTemplateSchema,
  dailyTemplateRecipientLimit,
  renderTemplate,
  sanitizeTemplateParam,
  toPublicTemplate,
} from "../src/server/chat-meta/metaTemplates";
import { ALLOWED_MEDIA_TYPES, MediaError, baseMimeType, downloadWhatsAppMedia, isTrustedMediaUrl } from "../src/server/chat-meta/metaMedia";
import { isRateLimited, resetRateLimit } from "../src/server/chat-meta/webhookGuards";
import { SecretBoxError, decryptSecret, encryptSecret, parseEncryptionKey } from "../src/lib/secretBox";
import type { MetaRouteResolver } from "../src/server/chat-meta/metaConnections";

const b64 = () => randomBytes(32).toString("base64");
const ENV_KEYS = [
  "CREDENTIALS_ENCRYPTION_KEY",
  "CREDENTIALS_ENCRYPTION_KEY_ID",
  "CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS",
  "META_GRAPH_BASE_URL",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_EMBEDDED_SIGNUP_CONFIG_ID",
  "META_WEBHOOK_VERIFY_TOKEN",
];
const saved: Record<string, string | undefined> = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const env = process.env as Record<string, string | undefined>;
function resetEnv() {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
}

// ---------- Firma ----------

test("firma: valida, alterada, sin cabecera y mal formada", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const header = signMetaBody(body, "secreto");
  assert.equal(isValidMetaSignature(body, header, "secreto"), true);
  assert.equal(isValidMetaSignature(body + " ", header, "secreto"), false);
  assert.equal(isValidMetaSignature(body, header, "otro"), false);
  assert.equal(isValidMetaSignature(body, null, "secreto"), false);
  assert.equal(isValidMetaSignature(body, "sha256=zz", "secreto"), false);
  assert.equal(isValidMetaSignature(body, header, ""), false);
});

test("token de verificacion se compara en tiempo constante (sin lanzar con largos distintos)", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abcd"), false);
});

// ---------- Cifrado y rotacion ----------

test("secretBox: cifra con id de clave y descifra", () => {
  env.CREDENTIALS_ENCRYPTION_KEY = b64();
  delete env.CREDENTIALS_ENCRYPTION_KEY_ID;
  const stored = encryptSecret("EAAB-token");
  assert.match(stored, /^enc:v2:k1:/);
  assert.equal(decryptSecret(stored), "EAAB-token");
  resetEnv();
});

test("secretBox: rotacion de clave sin romper lo cifrado antes", () => {
  const oldKey = b64();
  env.CREDENTIALS_ENCRYPTION_KEY = oldKey;
  env.CREDENTIALS_ENCRYPTION_KEY_ID = "k1";
  const stored = encryptSecret("token-viejo");

  env.CREDENTIALS_ENCRYPTION_KEY = b64();
  env.CREDENTIALS_ENCRYPTION_KEY_ID = "k2";
  env.CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS = `k1:${oldKey}`;
  assert.equal(decryptSecret(stored), "token-viejo");
  assert.match(encryptSecret("nuevo"), /^enc:v2:k2:/);

  delete env.CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS;
  assert.throws(() => decryptSecret(stored), (e) => e instanceof SecretBoxError && e.code === "KEY_UNKNOWN");
  resetEnv();
});

test("secretBox: clave debil o ausente se rechaza con mensaje accionable; dato danado no tumba otras lecturas", () => {
  delete env.CREDENTIALS_ENCRYPTION_KEY;
  assert.throws(() => encryptSecret("x"), (e) => e instanceof SecretBoxError && e.code === "KEY_MISSING");
  env.CREDENTIALS_ENCRYPTION_KEY = "clave-corta-facil";
  assert.throws(() => encryptSecret("x"), (e) => e instanceof SecretBoxError && e.code === "KEY_INVALID");
  assert.equal(parseEncryptionKey("a".repeat(64))?.length, 32);
  assert.equal(parseEncryptionKey("zz"), null);

  env.CREDENTIALS_ENCRYPTION_KEY = b64();
  const good = encryptSecret("ok");
  const damaged = good.slice(0, -4) + "AAAA";
  assert.throws(() => decryptSecret(damaged), (e) => e instanceof SecretBoxError && e.code === "DECRYPT_FAILED");
  assert.equal(decryptSecret(good), "ok");
  assert.equal(decryptSecret("texto-plano-heredado"), "texto-plano-heredado");
  assert.equal(decryptSecret(null), null);
  resetEnv();
});

// ---------- Entorno global ----------

test("entorno: faltantes con nombre y proposito; META_GRAPH_BASE_URL ignorada en produccion", () => {
  for (const key of ENV_KEYS) delete env[key];
  const status = getMetaEnvStatus();
  assert.equal(status.configured, false);
  assert.deepEqual(
    status.missing.map((m) => m.name).sort(),
    ["CREDENTIALS_ENCRYPTION_KEY", "META_APP_ID", "META_APP_SECRET", "META_EMBEDDED_SIGNUP_CONFIG_ID", "META_WEBHOOK_VERIFY_TOKEN"]
  );

  env.META_GRAPH_BASE_URL = "http://127.0.0.1:4010/";
  const nodeEnv = process.env.NODE_ENV;
  (env as Record<string, string | undefined>).NODE_ENV = "development";
  assert.equal(getGraphBaseUrl(), "http://127.0.0.1:4010");
  (env as Record<string, string | undefined>).NODE_ENV = "production";
  assert.equal(getGraphBaseUrl(), "https://graph.facebook.com");
  (env as Record<string, string | undefined>).NODE_ENV = nodeEnv;
  resetEnv();
});

test("errores de Graph se traducen a mensajes utiles", () => {
  assert.match(friendlyGraphMessage(100, 36007, "x"), /expiro/);
  assert.match(friendlyGraphMessage(190, null, "x"), /revocado/);
  assert.equal(friendlyGraphMessage(999, null, "texto original"), "texto original");
});

// ---------- Validadores y rate limit ----------

test("validadores de IDs: solo numericos", () => {
  assert.equal(asMetaId("123456"), "123456");
  assert.equal(asMetaId(123), "123");
  for (const bad of ["12a", "", "1; DROP", "../1", " ", null, undefined, {}, "9".repeat(40)]) {
    assert.equal(asMetaId(bad), null, String(bad));
  }
});

test("rate limit por IP", () => {
  resetRateLimit();
  const results = Array.from({ length: 5 }, () => isRateLimited("ip-1", 3, 1000));
  assert.deepEqual(results, [false, false, false, true, true]);
  assert.equal(isRateLimited("ip-2", 3, 1000), false);
  assert.equal(isRateLimited("ip-1", 3, 1000 + 61_000), false);
});

// ---------- Enrutamiento por activo ----------

const waPayload = (phoneNumberId: string, wabaId: string, id: string, text = "hola", extra: object = {}) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: wabaId,
      changes: [
        {
          field: "messages",
          value: {
            metadata: { display_phone_number: "5691", phone_number_id: phoneNumberId },
            contacts: [{ profile: { name: "Ana" }, wa_id: "56990000001" }],
            messages: [{ from: "56990000001", id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
            ...extra,
          },
        },
      ],
    },
  ],
});

const noTouch = async () => {};
const resolver: MetaRouteResolver = async (target) => {
  if (target.kind === "WHATSAPP" && target.phoneNumberId === "111") return { connectionId: "c-a", clinicId: "clinic-a", channel: "WHATSAPP", phoneNumberId: "111" };
  if (target.kind === "WHATSAPP" && target.phoneNumberId === "222") return { connectionId: "c-b", clinicId: "clinic-b", channel: "WHATSAPP", phoneNumberId: "222" };
  return null;
};

function freshDb() {
  const db = new InMemoryChatDb();
  setMetaChatDbForTests(db);
  return db;
}
const count = async (db: InMemoryChatDb, name: string, filter: object = {}) =>
  (await (db.collection(name) as any).find(filter).toArray()).length;

test("enrutamiento: cada evento llega solo a la sede dueña del phone_number_id; desconocidos se ignoran", async () => {
  const db = freshDb();
  const a = await processMetaWebhook(waPayload("111", "900", "wamid.A1", "para A"), resolver, noTouch);
  const b = await processMetaWebhook(waPayload("222", "901", "wamid.B1", "para B"), resolver, noTouch);
  const x = await processMetaWebhook(waPayload("333", "902", "wamid.X1", "numero ajeno"), resolver, noTouch);
  assert.equal(a.ingested, 1);
  assert.equal(b.ingested, 1);
  assert.deepEqual([x.ingested, x.ignored], [0, 1]);

  assert.equal(await count(db, "meta_chat_messages", { clinicId: "clinic-a", text: "para A" }), 1);
  assert.equal(await count(db, "meta_chat_messages", { clinicId: "clinic-a", text: "para B" }), 0);
  assert.equal(await count(db, "meta_chat_messages", { clinicId: "clinic-b", text: "para B" }), 1);
  assert.equal(await count(db, "meta_chat_messages"), 2);
  setMetaChatDbForTests(null);
});

test("enrutamiento: ids invalidos y Messenger/Instagram sin conexion no escriben nada", async () => {
  const db = freshDb();
  const bad = await processMetaWebhook(waPayload("111; DROP", "900", "wamid.Z1"), resolver, noTouch);
  assert.equal(bad.ingested + bad.ignored, 0);
  const page = await processMetaWebhook(
    { object: "page", entry: [{ id: "555", messaging: [{ sender: { id: "777" }, recipient: { id: "555" }, timestamp: Date.now(), message: { mid: "m1", text: "hola" } }] }] },
    resolver,
    noTouch
  );
  assert.deepEqual([page.ingested, page.ignored], [0, 1]);
  assert.equal(await count(db, "meta_chat_messages"), 0);
  setMetaChatDbForTests(null);
});

test("los estados (statuses) tambien se validan contra la sede", async () => {
  const db = freshDb();
  await processMetaWebhook(waPayload("111", "900", "wamid.IN1"), resolver, noTouch);
  // Mensaje saliente de la sede A
  const conv = await (db.collection("meta_chat_conversations") as any).findOne({ clinicId: "clinic-a" });
  await (db.collection("meta_chat_messages") as any).insertOne({
    conversationId: conv._id, clinicId: "clinic-a", channel: "WHATSAPP", direction: "OUTBOUND", status: "SENT",
    externalMessageId: "wamid.OUT1", text: "r", createdAt: new Date(), attachments: [], rawPayload: null,
  });
  const status = (phone: string) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "900", changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, statuses: [{ id: "wamid.OUT1", status: "read" }] } }] }],
  });
  // Un estado que llega por el numero de la sede B no debe tocar el mensaje de A.
  await processMetaWebhook(status("222"), resolver, noTouch);
  assert.equal((await (db.collection("meta_chat_messages") as any).findOne({ externalMessageId: "wamid.OUT1" })).status, "SENT");
  await processMetaWebhook(status("111"), resolver, noTouch);
  assert.equal((await (db.collection("meta_chat_messages") as any).findOne({ externalMessageId: "wamid.OUT1" })).status, "READ");
  setMetaChatDbForTests(null);
});

test("raw guardado es solo el mensaje, no el lote completo", () => {
  const payload = waPayload("111", "900", "wamid.R1", "hola");
  const { inbound } = parseMetaWebhook(payload);
  assert.equal(inbound.length, 1);
  assert.equal((inbound[0].raw as { id?: string }).id, "wamid.R1");
  assert.equal("entry" in inbound[0].raw, false);
});

// ---------- Deduplicacion ----------

test("dedupe: el mismo mensaje dos veces no se duplica ni suma no leidos", async () => {
  const db = freshDb();
  await processMetaWebhook(waPayload("111", "900", "wamid.D1"), resolver, noTouch);
  const again = await processMetaWebhook(waPayload("111", "900", "wamid.D1"), resolver, noTouch);
  assert.equal(again.duplicates, 1);
  assert.equal(await count(db, "meta_chat_messages"), 1);
  const conv = await (db.collection("meta_chat_conversations") as any).findOne({ clinicId: "clinic-a" });
  assert.equal(conv.unreadCount, 1);
  setMetaChatDbForTests(null);
});

test("dedupe: entregas simultaneas del mismo mensaje dejan una sola fila (indice unico)", async () => {
  const db = freshDb();
  await Promise.all(Array.from({ length: 6 }, () => processMetaWebhook(waPayload("111", "900", "wamid.C1"), resolver, noTouch)));
  assert.equal(await count(db, "meta_chat_messages"), 1);
  const conv = await (db.collection("meta_chat_conversations") as any).findOne({ clinicId: "clinic-a" });
  assert.equal(conv.unreadCount, 1);
  assert.ok(conv.lastInboundAt instanceof Date);
  setMetaChatDbForTests(null);
});

// ---------- Carrera del estado de entrega ----------

test("estado de entrega antes de guardar el ID externo: se aplica al reconciliar y no se pisa con SENT", async () => {
  const db = freshDb();
  const messages = db.collection("meta_chat_messages") as any;
  const _id = new ObjectId();
  await messages.insertOne({
    _id, conversationId: new ObjectId(), clinicId: "clinic-a", channel: "WHATSAPP", direction: "OUTBOUND",
    status: "QUEUED", externalMessageId: null, text: "hola", createdAt: new Date(), attachments: [], rawPayload: null,
  });

  // Llegan "delivered" y luego "sent" (desordenados) antes de que el envio guarde su ID.
  await MetaChatService.applyDeliveryStatus({ clinicId: "clinic-a", externalMessageId: "wamid.RACE", status: "DELIVERED", errorMessage: null });
  await MetaChatService.applyDeliveryStatus({ clinicId: "clinic-a", externalMessageId: "wamid.RACE", status: "SENT", errorMessage: null });
  assert.equal(await count(db, "meta_chat_pending_statuses"), 2);

  // El envio termina: guarda ID, intenta pasar a SENT solo desde QUEUED y reconcilia.
  await messages.updateOne({ _id }, { $set: { externalMessageId: "wamid.RACE" } });
  await messages.updateOne({ _id, status: "QUEUED" }, { $set: { status: "SENT" } });
  await reconcilePendingStatuses("clinic-a", "wamid.RACE");
  assert.equal((await messages.findOne({ _id })).status, "DELIVERED");
  assert.equal(await count(db, "meta_chat_pending_statuses"), 0);

  // Un "sent" tardio no retrocede el estado.
  await MetaChatService.applyDeliveryStatus({ clinicId: "clinic-a", externalMessageId: "wamid.RACE", status: "SENT", errorMessage: null });
  assert.equal((await messages.findOne({ _id })).status, "DELIVERED");
  assert.equal(await count(db, "meta_chat_pending_statuses"), 0);
  setMetaChatDbForTests(null);
});

// ---------- Eliminacion de datos (signed_request) ----------

function signedRequest(payload: Record<string, unknown>, secret: string) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body, "utf8").digest("base64url");
  return `${sig}.${body}`;
}

test("signed_request: firma valida devuelve el user_id; firma, algoritmo o id invalidos se rechazan", () => {
  const good = signedRequest({ algorithm: "HMAC-SHA256", user_id: "1234567890", issued_at: 1 }, "secreto");
  assert.deepEqual(parseSignedRequest(good, "secreto"), { userId: "1234567890" });
  assert.equal(parseSignedRequest(good, "otro-secreto"), null);
  assert.equal(parseSignedRequest(good + "x", "secreto"), null);
  assert.equal(parseSignedRequest("sin-punto", "secreto"), null);
  assert.equal(parseSignedRequest(signedRequest({ algorithm: "HS1", user_id: "1" }, "secreto"), "secreto"), null);
  assert.equal(parseSignedRequest(signedRequest({ algorithm: "HMAC-SHA256", user_id: "abc; drop" }, "secreto"), "secreto"), null);
  assert.equal(parseSignedRequest(good, ""), null);
});

test("codigo de confirmacion: 16 hex en mayusculas y unico", () => {
  const a = newConfirmationCode();
  assert.ok(isValidConfirmationCode(a));
  assert.notEqual(a, newConfirmationCode());
  assert.equal(isValidConfirmationCode("zz"), false);
});

// ---------- Plantillas de WhatsApp (funciones puras) ----------

test("plantillas: variables consecutivas, validacion de formato y vista previa", () => {
  assert.equal(countVariables("Hola {{1}}, cita {{2}} y {{1}}"), 2);
  assert.throws(() => countVariables("Hola {{1}} y {{3}}"), TemplateValidationError);
  const ok = createTemplateSchema.safeParse({ name: "recordatorio_cita", category: "UTILITY", body: "Hola {{1}}, te esperamos.", examples: ["Ana"] });
  assert.equal(ok.success, true);
  assert.equal(ok.success && ok.data.language, "es");
  for (const bad of [
    { name: "Mayus", category: "UTILITY", body: "Hola", examples: [] },
    { name: "a_b", category: "OTRA", body: "Hola", examples: [] },
    { name: "a_b", category: "UTILITY", body: "{{1}} hola", examples: ["x"] },
    { name: "a_b", category: "UTILITY", body: "Hola {{1}} ok", examples: [] },
    { name: "a_b", category: "UTILITY", body: "x".repeat(1025), examples: [] },
  ]) {
    assert.equal(createTemplateSchema.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal(renderTemplate("Hola {{1}} el {{2}}", ["Ana", "lunes"]), "Hola Ana el lunes");
  assert.equal(sanitizeTemplateParam("a\n\tb    c"), "a b c");
});

test("plantillas: normaliza lo que devuelve Meta y el limite diario es configurable", () => {
  const t = toPublicTemplate({ id: "1", name: "x", status: "REJECTED", category: "MARKETING", language: "es", rejected_reason: "INVALID_FORMAT", components: [{ type: "BODY", text: "Hola {{1}} ok" }] });
  assert.equal(t.statusLabel, "Rechazada");
  assert.equal(t.categoryLabel, "Marketing");
  assert.equal(t.variableCount, 1);
  assert.equal(t.rejectedReason, "INVALID_FORMAT");
  assert.equal(toPublicTemplate({ name: "y", status: "RARO", category: "UTILITY", language: "es" }).status, "OTHER");
  const saved = process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT;
  delete process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT;
  assert.equal(dailyTemplateRecipientLimit(), 250);
  process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT = "5";
  assert.equal(dailyTemplateRecipientLimit(), 5);
  if (saved === undefined) delete process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT;
  else process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT = saved;
});

// ---------- Medios (imagen, audio, documento) ----------

test("medios: el webhook extrae el id del medio y descarta ids no numericos", () => {
  const msg = (type: string, body: Record<string, unknown>) => ({ from: "56911112222", id: "wamid.M", timestamp: "1", type, [type]: body });
  assert.deepEqual(whatsappMedia(msg("image", { id: "3000000000000001", mime_type: "image/jpeg", caption: "hola" })), {
    kind: "image", mediaId: "3000000000000001", mimeType: "image/jpeg", filename: null,
  });
  assert.equal(whatsappMedia(msg("document", { id: "3000000000000002", mime_type: "application/pdf", filename: "receta.pdf" }))?.filename, "receta.pdf");
  assert.equal(whatsappMedia(msg("audio", { id: "../etc/passwd" })), null);
  assert.equal(whatsappMedia(msg("text", { body: "hola" })), null);
});

test("medios: solo se descargan desde hosts de Meta y con tipos permitidos", () => {
  resetEnv();
  assert.equal(isTrustedMediaUrl("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1"), true);
  assert.equal(isTrustedMediaUrl("https://evil.example.com/x"), false);
  assert.equal(isTrustedMediaUrl("http://lookaside.fbsbx.com/x"), false);
  assert.equal(isTrustedMediaUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(baseMimeType("audio/ogg; codecs=opus"), "audio/ogg");
  assert.ok(ALLOWED_MEDIA_TYPES["image/jpeg"] && !ALLOWED_MEDIA_TYPES["text/html"] && !ALLOWED_MEDIA_TYPES["application/x-msdownload"]);
});

test("medios: descarga con token, rechaza tipos no permitidos, tamano declarado y exceso en el flujo", async () => {
  const { startFakeGraph } = await import("./fakes/fakeGraphServer.mjs");
  const fake = await startFakeGraph({ port: 0 });
  fake.state().tokens.set("TOKEN_MEDIA", { waba: "1", phone: "2" });
  env.META_GRAPH_BASE_URL = fake.url;
  try {
    const ok = await downloadWhatsAppMedia("3000000000000001", "TOKEN_MEDIA");
    assert.equal(ok.mimeType, "image/jpeg");
    assert.ok(ok.data.length > 10 && ok.inline);
    assert.ok(fake.state().calls.filter((c: any) => c.path === "/__media/3000000000000001").every((c: any) => c.hasToken));

    await assert.rejects(downloadWhatsAppMedia("3000000000000003", "TOKEN_MEDIA"), (e: any) => e.status === 415);
    await assert.rejects(downloadWhatsAppMedia("3000000000000002", "TOKEN_MEDIA"), (e: any) => e.status === 413);
    await assert.rejects(downloadWhatsAppMedia("3000000000000001", "TOKEN_INVALIDO"), (e: any) => e instanceof MediaError);
    await assert.rejects(downloadWhatsAppMedia("abc", "TOKEN_MEDIA"), (e: any) => e.status === 400);

    // Meta no declara el tamano: se corta al pasar el tope mientras se lee.
    env.META_MEDIA_MAX_MB = "0.001";
    await assert.rejects(downloadWhatsAppMedia("3000000000000004", "TOKEN_MEDIA"), (e: any) => e.status === 413);
  } finally {
    delete env.META_MEDIA_MAX_MB;
    resetEnv();
    await fake.close();
  }
});

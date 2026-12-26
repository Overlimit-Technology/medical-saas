// PS12 · Servicio de mensajería: unitarias (teléfono, canal, consentimiento, horas de silencio) + contra la base con
// la API de Meta simulada (tests/fakes/fakeGraphServer.mjs) + webhook firmado (válido e inválido).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";

import { isChileanMobile, maskPhone, toE164 } from "../src/lib/phone";
import { quietUntil } from "../src/lib/quietHours";
import { channelBlock, planChannels, type RecipientFacts } from "../src/server/messaging/policy";
import { TEMPLATE_CATALOG, cleanParam, fillTemplate } from "../src/server/messaging/catalog";
import { prisma } from "../src/lib/prisma";
import { encryptSecret } from "../src/lib/secretBox";
import { MessagingService, setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { applyTemplateStatusEvent, refreshQuality, submitTemplate, syncTemplateStatuses } from "../src/server/messaging/templates";
import { signMetaBody } from "../src/server/chat-meta/metaWebhook";
import { handleMetaWebhookEvent } from "../src/server/chat-meta/webhookHandler";
import { InMemoryChatDb } from "../src/server/chat-meta/testing/inMemoryMongo";
import { setChatDbForTests } from "../src/server/chat-meta/chatStore";

// ---------- Unitarias ----------

test("teléfono: E.164 chileno, internacional y lo ambiguo queda fuera", () => {
  assert.equal(toE164("9 1234 5678"), "+56912345678");
  assert.equal(toE164("+56 9 1234 5678"), "+56912345678");
  assert.equal(toE164("56912345678"), "+56912345678");
  assert.equal(toE164("(2) 2345 6789"), "+56223456789");
  assert.equal(toE164("0056912345678"), "+56912345678");
  assert.equal(toE164("+54 9 11 2345 6789"), "+5491123456789");
  assert.equal(toE164("12345678"), null, "8 dígitos sin el 9: ambiguo");
  assert.equal(toE164("+56 1234"), null);
  assert.equal(toE164("abc"), null);
  assert.equal(toE164(""), null);
  assert.equal(isChileanMobile("+56912345678"), true);
  assert.equal(isChileanMobile("+56223456789"), false);
  assert.equal(maskPhone("+56912345678"), "+56 9 •••• 5678");
});

test("horas de silencio en hora de Chile, también cruzando medianoche y con cambio de horario", () => {
  // 2026-07-01 23:30 en Chile (invierno, UTC-4) = 03:30 UTC del 2.
  const winterNight = new Date("2026-07-02T03:30:00Z");
  const until = quietUntil("21:00", "08:00", winterNight);
  assert.equal(until?.toISOString(), "2026-07-02T12:00:00.000Z", "termina a las 08:00 de Chile");
  // 2026-12-04 15:00 en Chile (verano, UTC-3) = 18:00 UTC: fuera del silencio.
  assert.equal(quietUntil("21:00", "08:00", new Date("2026-12-04T18:00:00Z")), null);
  // 2026-12-04 22:00 de Chile (verano) → hasta las 08:00 del 5 (11:00 UTC).
  assert.equal(quietUntil("21:00", "08:00", new Date("2026-12-05T01:00:00Z"))?.toISOString(), "2026-12-05T11:00:00.000Z");
  assert.equal(quietUntil(null, "08:00"), null);
  assert.equal(quietUntil("08:00", "08:00"), null);
});

test("consentimiento y elección de canal", () => {
  const base: RecipientFacts = { email: "a@b.cl", phoneE164: "+56912345678", communicationsConsent: null, channelConsent: {} };
  const wa = { connected: true, templateApproved: true };
  // Transaccional: sale aunque no se haya preguntado; un «no» por canal lo bloquea.
  assert.deepEqual(planChannels("auto", base, true, wa).usable, ["whatsapp", "email"]);
  assert.equal(channelBlock("whatsapp", { ...base, channelConsent: { whatsapp: false } }, true, wa), "CHANNEL_DECLINED");
  // La baja de comunicaciones no frena un recordatorio; sí una encuesta.
  assert.equal(channelBlock("email", { ...base, communicationsConsent: false }, true, wa), null);
  assert.equal(channelBlock("email", { ...base, communicationsConsent: false }, false, wa), "NO_CONSENT");
  assert.equal(channelBlock("email", base, false, wa), "NO_CONSENT", "encuesta sin consentimiento explícito");
  assert.equal(channelBlock("email", { ...base, communicationsConsent: true }, false, wa), null);
  // WhatsApp necesita número, conexión y plantilla aprobada; si no, «auto» cae a correo.
  assert.equal(channelBlock("whatsapp", { ...base, phoneE164: null }, true, wa), "NO_PHONE");
  assert.equal(channelBlock("whatsapp", base, true, { connected: false, templateApproved: false }), "WA_NOT_CONNECTED");
  assert.equal(channelBlock("whatsapp", base, true, { connected: true, templateApproved: false }), "WA_TEMPLATE");
  assert.deepEqual(planChannels("auto", base, true, { connected: false, templateApproved: false }).usable, ["email"]);
  assert.deepEqual(planChannels("whatsapp", { ...base, email: null }, true, { connected: false, templateApproved: false }).usable, []);
});

test("catálogo: variables numeradas, ninguna al principio ni al final, y parámetros limpios", () => {
  for (const t of TEMPLATE_CATALOG) {
    const nums = Array.from(t.body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1]));
    assert.deepEqual(Array.from(new Set(nums)).sort((a, b) => a - b), t.variables.map((_, i) => i + 1), t.key);
    assert.equal(t.example.length, t.variables.length, t.key);
    assert.ok(!/^\{\{/.test(t.body) && !/\}\}\.?$/.test(t.body), `${t.key}: Meta rechaza variables al borde`);
    assert.match(t.name, /^[a-z0-9_]+$/);
  }
  assert.equal(fillTemplate("Hola {{1}}, {{2}}", ["Ana", "ok"]), "Hola Ana, ok");
  assert.equal(cleanParam("a\nb\t c      d"), "a b  c   d", "sin saltos ni tabs y nunca 4 espacios seguidos");
});

// ---------- Base de datos + Meta simulada ----------

const ENV_KEYS = ["CREDENTIALS_ENCRYPTION_KEY", "CREDENTIALS_ENCRYPTION_KEY_ID", "META_GRAPH_BASE_URL", "META_APP_ID", "META_APP_SECRET", "META_WEBHOOK_VERIFY_TOKEN"];
const env = process.env as Record<string, string | undefined>;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, env[k]]));
const stamp = Date.now();
let fake: { url: string; state: () => { calls: Array<{ method: string; path: string; body: unknown }>; config: Record<string, unknown> }; close: () => Promise<void> };
let clinicId = "";
const sentMail: Array<{ to: string; subject: string; text: string }> = [];

async function fakeToken() {
  const res = await fetch(`${fake.url}/v27.0/oauth/access_token?client_id=123456789&client_secret=fake-app-secret&code=FAKE_CODE_A`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function newPatient(data: { email?: string | null; phone?: string | null; communicationsConsent?: boolean | null; channelConsent?: object; accepted?: boolean }) {
  const n = Math.floor(Math.random() * 1e8);
  return prisma.patient.create({
    data: {
      clinicId,
      firstName: "Prueba",
      lastName: `Mensajería ${n}`,
      run: `${n}-K`,
      runNormalized: `${n}K${stamp}`,
      email: data.email ?? null,
      phone: data.phone ?? null,
      communicationsConsent: data.communicationsConsent ?? null,
      channelConsent: data.channelConsent ?? undefined,
      // 2.6: sin consentimiento aceptado, los avisos solo salen por correo.
      consentAcceptedAt: data.accepted ? new Date() : null,
    },
  });
}

before(async () => {
  env.CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  env.CREDENTIALS_ENCRYPTION_KEY_ID = "k1";
  env.META_APP_ID = "123456789";
  env.META_APP_SECRET = "fake-app-secret";
  const { startFakeGraph } = (await import("./fakes/fakeGraphServer.mjs" as string)) as { startFakeGraph: (o: { port: number }) => Promise<typeof fake> };
  fake = await startFakeGraph({ port: 0 });
  env.META_GRAPH_BASE_URL = fake.url;
  setChatDbForTests("real", new InMemoryChatDb() as never);
  setChatDbForTests("demo", new InMemoryChatDb() as never);
  setMessagingDepsForTests({
    sendEmail: async (input) => {
      sentMail.push(input);
      return { ok: true, messageId: `mail-${sentMail.length}` };
    },
  });
  const clinic = await prisma.clinic.create({ data: { name: `zz Mensajería ${stamp}`, city: "Santiago" } });
  clinicId = clinic.id;
});

after(async () => {
  setMessagingDepsForTests(null);
  if (clinicId) {
    await prisma.outboundMessage.deleteMany({ where: { clinicId } });
    await prisma.whatsAppTemplate.deleteMany({ where: { clinicId } });
    await prisma.metaConnection.deleteMany({ where: { clinicId } });
    await prisma.patient.deleteMany({ where: { clinicId } });
    await prisma.clinicSettings.deleteMany({ where: { clinicId } });
    await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
  }
  await fake?.close();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete env[k];
    else env[k] = saved[k];
  }
  await prisma.$disconnect();
});

const reminderVars = TEMPLATE_CATALOG[0].example;

test("sin WhatsApp conectado: «auto» sale por correo y queda registrado", async () => {
  const p = await newPatient({ email: "paciente.prueba@medigest.test", phone: "+56 9 1234 5678" });
  const r = await MessagingService.send({ clinicId, patientId: p.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(r.status, "SENT");
  assert.equal(r.channel, "email");
  const row = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } });
  assert.equal(row.channel, "email");
  assert.equal(row.toAddress, "paciente.prueba@medigest.test");
  assert.ok(row.sentAt);
  assert.match(sentMail.at(-1)!.text, /te recordamos tu cita en Clínica Centro/);

  // Sin correo ni WhatsApp: no se envía y el motivo queda escrito.
  const nobody = await newPatient({});
  const s = await MessagingService.send({ clinicId, patientId: nobody.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(s.status, "SKIPPED");
  assert.match(s.reason ?? "", /No tiene correo registrado/);

  // Encuesta sin consentimiento: no sale.
  const enc = await MessagingService.send({ clinicId, patientId: p.id, channel: "email", template: "encuesta", variables: ["Ana", "Sede", "https://x.cl/e"], purpose: "encuesta" });
  assert.equal(enc.status, "SKIPPED");

  // Paciente de otra sede: 404 y sin fila.
  const before = await prisma.outboundMessage.count({ where: { clinicId } });
  await assert.rejects(
    MessagingService.send({ clinicId, patientId: "no-existe", channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" }),
    (e: Error & { status?: number }) => e.status === 404,
  );
  assert.equal(await prisma.outboundMessage.count({ where: { clinicId } }), before);
});

test("WhatsApp con la API de Meta simulada: plantilla, envío, calidad, falla con respaldo por correo", async () => {
  const token = await fakeToken();
  await prisma.metaConnection.create({
    data: { clinicId, channel: "WHATSAPP", status: "CONNECTED", wabaId: "1000000000000001", phoneNumberId: "2000000000000001", displayPhoneNumber: "+56 9 1111 2222", accessTokenEnc: encryptSecret(token) },
  });

  // Sin plantilla aprobada, «auto» usa el correo.
  const p = await newPatient({ email: "wa.prueba@medigest.test", phone: "912345678", accepted: true });
  const r0 = await MessagingService.send({ clinicId, patientId: p.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(r0.channel, "email");

  // Se envía a Meta, Meta la aprueba, se sincroniza.
  const submitted = await submitTemplate(clinicId, "recordatorio_cita");
  assert.equal(submitted.status, "PENDING");
  await fetch(`${fake.url}/__control/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "zensya_recordatorio_cita" }) });
  const synced = await syncTemplateStatuses(clinicId);
  assert.equal(synced.find((t) => t.key === "recordatorio_cita")?.status, "APPROVED");

  const conn = await refreshQuality(clinicId);
  assert.equal(conn.qualityRating, "GREEN");
  assert.equal(conn.messagingLimitTier, "TIER_1K");

  const r1 = await MessagingService.send({ clinicId, patientId: p.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(r1.status, "SENT");
  assert.equal(r1.channel, "whatsapp");
  const row = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r1.id } });
  assert.match(row.providerMessageId ?? "", /^wamid\./);
  assert.equal(row.toAddress, "+56912345678");
  const call = fake.state().calls.filter((c) => c.path.endsWith("/messages")).at(-1)!;
  assert.equal((call.body as { to: string }).to, "56912345678", "a Meta va sin el +");

  // Si Meta rechaza el envío, se registra la falla y «auto» lo manda por correo apuntando al intento fallido.
  fake.state().config.failSend = true;
  const r2 = await MessagingService.send({ clinicId, patientId: p.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  fake.state().config.failSend = false;
  assert.equal(r2.status, "SENT");
  assert.equal(r2.channel, "email");
  const fallback = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r2.id } });
  const failed = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: fallback.fallbackFromId! } });
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.channel, "whatsapp");

  // «No» por WhatsApp: ni siquiera se intenta.
  const declined = await newPatient({ email: "no.wa@medigest.test", phone: "+56987654321", channelConsent: { whatsapp: false } });
  const r3 = await MessagingService.send({ clinicId, patientId: declined.id, channel: "auto", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(r3.channel, "email");
});

test("webhook firmado: actualiza entregado y leído; firma inválida 401; plantilla rechazada", async () => {
  const p = await newPatient({ phone: "+56911112222", accepted: true });
  const r = await MessagingService.send({ clinicId, patientId: p.id, channel: "whatsapp", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(r.status, "SENT");
  const wamid = (await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } })).providerMessageId!;

  const statusPayload = (status: string) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "1000000000000001", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "2000000000000001", display_phone_number: "56911112222" }, statuses: [{ id: wamid, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: "56911112222" }] } }] }],
  });
  const post = (payload: unknown, secret = "fake-app-secret", ip = "203.0.113.90") => {
    const raw = JSON.stringify(payload);
    return handleMetaWebhookEvent(
      new Request("http://localhost/api/webhooks/meta", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signMetaBody(raw, secret), "x-forwarded-for": ip }, body: raw }),
    );
  };

  const bad = await post(statusPayload("delivered"), "otro-secreto");
  assert.equal(bad.status, 401);
  assert.equal((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } })).status, "SENT", "firma inválida no cambia nada");

  assert.equal((await post(statusPayload("delivered"))).status, 200);
  assert.equal((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } })).status, "DELIVERED");
  assert.equal((await post(statusPayload("read"))).status, 200);
  const read = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } });
  assert.equal(read.status, "READ");
  assert.ok(read.readAt);
  // Un «entregado» que llega tarde no retrocede el estado.
  await post(statusPayload("delivered"));
  assert.equal((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } })).status, "READ");

  // Plantilla rechazada por Meta (webhook message_template_status_update).
  const tpl = { object: "whatsapp_business_account", entry: [{ id: "1000000000000001", changes: [{ field: "message_template_status_update", value: { event: "REJECTED", message_template_name: "zensya_recordatorio_cita", message_template_language: "es", reason: "INVALID_FORMAT" } }] }] };
  assert.equal((await post(tpl)).status, 200);
  const row = await prisma.whatsAppTemplate.findUniqueOrThrow({ where: { clinicId_key: { clinicId, key: "recordatorio_cita" } } });
  assert.equal(row.status, "REJECTED");
  assert.equal(row.rejectedReason, "INVALID_FORMAT");
  assert.equal(await applyTemplateStatusEvent({ wabaId: "999", name: "zensya_recordatorio_cita", event: "APPROVED" }), 0, "otra WABA no toca nada");

  // Con la plantilla rechazada, «whatsapp» ya no se intenta.
  const s = await MessagingService.send({ clinicId, patientId: p.id, channel: "whatsapp", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  assert.equal(s.status, "SKIPPED");
  assert.match(s.reason ?? "", /aún no está aprobada/);
});

test("horas de silencio: queda en cola y el despachador la envía al terminar", async () => {
  await prisma.clinicSettings.upsert({ where: { clinicId }, create: { clinicId, crmQuietStart: "00:00", crmQuietEnd: "23:59" }, update: { crmQuietStart: "00:00", crmQuietEnd: "23:59" } });
  const p = await newPatient({ email: "silencio@medigest.test" });
  const r = await MessagingService.send({ clinicId, patientId: p.id, channel: "email", template: "recordatorio_cita", variables: reminderVars, purpose: "recordatorio" });
  // Si la prueba corre justo en el último minuto del día, el silencio ya terminó: solo se revisa lo demás.
  if (r.status === "QUEUED") {
    const queued = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } });
    assert.ok(queued.sendAfter);
    const mails = sentMail.length;
    await prisma.outboundMessage.update({ where: { id: r.id }, data: { sendAfter: new Date(Date.now() - 1000) } });
    const d = await MessagingService.dispatchQueued();
    assert.ok(d.sent >= 1);
    assert.equal((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: r.id } })).status, "SENT");
    assert.equal(sentMail.length, mails + 1);
    const again = await MessagingService.dispatchQueued();
    assert.equal(again.processed, 0, "no se envía dos veces");
  }
  await prisma.clinicSettings.update({ where: { clinicId }, data: { crmQuietStart: null, crmQuietEnd: null } });
});

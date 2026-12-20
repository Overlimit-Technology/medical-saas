// Pruebas unitarias del CRM de mensajeria (sin Meta real, sin Mongo, sin servidor).
// Ejecutar: npm run test:crm   (necesita DATABASE_URL definida, pero no se conecta a la base)
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { after, before } from "node:test";
import { ObjectId } from "mongodb";
import {
  CUSTOMER_SERVICE_WINDOW_MS,
  formatRemaining,
  matchesTab,
  normalizeTags,
  sniffMatchesMime,
  statusAfterInbound,
  tabCounts,
  validateOutboundAttachment,
  windowInfo,
} from "../src/domain/messaging/inboxRules";
import { InMemoryChatDb } from "../src/server/chat-meta/testing/inMemoryMongo";
import { setChatDbForTests } from "../src/server/chat-meta/chatStore";
import { MetaChatService, resetInboxIndexesForTests } from "../src/server/chat-meta/MetaChatService";
import { setInboxDirectoryForTests, type InboxDirectory } from "../src/server/chat-meta/inboxDirectory";
import { setTransportForTests, realTransport, type SendContext } from "../src/server/chat-meta/transport";
import { buildDemoSeed } from "../src/server/chat-meta/demo/demoSeed";
import { DEMO_DELIVERED_AFTER_MS, DEMO_READ_AFTER_MS, demoStatusAt } from "../src/server/chat-meta/demo/demoData";
import { processMetaWebhook } from "../src/server/chat-meta/processMetaWebhook";
import { parseMetaWebhook } from "../src/server/chat-meta/metaWebhook";
import type { MetaRouteResolver } from "../src/server/chat-meta/metaConnections";
import { answerSimulated } from "../src/server/chat-meta/assistant/simulatedAssistant";
import { buildPseudonymizedTranscript, mapBack } from "../src/server/chat-meta/assistant/geminiAssistant";
import { ASSISTANT_LIMITS, buildAssistantContext, checkAssistantLimits, chooseAssistantProvider, resetAssistantLimitsForTests } from "../src/server/chat-meta/assistant/assistantService";
import { downloadMessagingMedia } from "../src/server/chat-meta/metaMedia";
import { memoryQuota, setWhatsAppQuotaForTests } from "../src/server/messaging/whatsappQuota";
import type { MetaConversationDoc, MetaMessageDoc, TeamMember } from "../src/server/chat-meta/inboxTypes";

// El Graph falso es un modulo ESM (.mjs): se carga con import() dinamico.
type FakeModule = {
  FAKE_PAGES: { A: { id: string; instagram: { id: string } }; B: { id: string } };
  messagingPayload: (input: Record<string, unknown>) => Record<string, unknown>;
  messagingReceiptPayload: (input: Record<string, unknown>) => Record<string, unknown>;
  whatsappMessagePayload: (input: Record<string, unknown>) => Record<string, unknown>;
  startFakeGraph: (input: { port: number }) => Promise<{ url: string; appId: string; appSecret: string; state: () => { calls: Array<{ method: string; path: string }> }; close: () => Promise<void> }>;
};
const loadFake = () => import("./fakes/fakeGraphServer.mjs" as string) as Promise<FakeModule>;

const env = process.env as Record<string, string | undefined>;
const TEAM: TeamMember[] = [
  { id: "u-camila", name: "Camila Rojas", role: "Secretaría", initials: "CR" },
  { id: "u-ignacio", name: "Ignacio Pérez", role: "Administración", initials: "IP" },
  { id: "u-valentina", name: "Dra. Valentina Soto", role: "Dermatología", initials: "VS" },
];
const directory: InboxDirectory = {
  async ensureAccess(clinicId, userId) {
    if (clinicId !== "clinic-demo" || !TEAM.some((m) => m.id === userId)) throw new Error("No tienes acceso a la sede actual.");
  },
  async userLabel(userId) {
    return TEAM.find((m) => m.id === userId)?.name ?? "Equipo";
  },
  async listTeam() {
    return TEAM;
  },
};

type Dbs = { real: InMemoryChatDb; demo: InMemoryChatDb };
function freshStores(): Dbs {
  const dbs = { real: new InMemoryChatDb(), demo: new InMemoryChatDb() };
  setChatDbForTests("real", dbs.real);
  setChatDbForTests("demo", dbs.demo);
  resetInboxIndexesForTests();
  return dbs;
}
const rows = async (db: InMemoryChatDb, name: string, filter: object = {}) =>
  (await (db.collection(name) as unknown as { find(f: object): { toArray(): Promise<Array<Record<string, unknown>>> } }).find(filter).toArray());

before(() => {
  setInboxDirectoryForTests(directory);
  // 2.4: el cupo de WhatsApp se cuenta en memoria (sin base de datos).
  setWhatsAppQuotaForTests(memoryQuota({ included: 1000, overageEnabled: true }));
});
after(() => {
  setWhatsAppQuotaForTests(null);
  setInboxDirectoryForTests(null);
  setChatDbForTests("real", null);
  setChatDbForTests("demo", null);
  setTransportForTests(null);
  delete env.CRM_DEMO_MODE;
});

// ---------- Reglas puras ----------

test("ventana de 24 h: abierta, por vencer, vencida y sin mensajes del contacto", () => {
  const now = new Date("2026-11-17T15:00:00Z");
  assert.equal(windowInfo(new Date(now.getTime() - 60_000), now).open, true);
  assert.equal(windowInfo(new Date(now.getTime() - CUSTOMER_SERVICE_WINDOW_MS + 1000), now).open, true);
  assert.equal(windowInfo(new Date(now.getTime() - CUSTOMER_SERVICE_WINDOW_MS), now).open, false);
  assert.equal(windowInfo(null, now).open, false);
  assert.equal(formatRemaining(23 * 3600_000 + 46 * 60_000), "23 h 46 min");
  assert.equal(formatRemaining(5 * 60_000), "5 min");
});

test("pestanas Mias / Sin asignar / Todas con contadores", () => {
  const items = [{ assignedToUserId: "a" }, { assignedToUserId: null }, { assignedToUserId: "b" }, { assignedToUserId: "a" }];
  assert.deepEqual(tabCounts(items, "a"), { mine: 2, unassigned: 1, all: 4 });
  assert.equal(matchesTab({ assignedToUserId: null }, "mine", "a"), false);
});

test("estados: un mensaje nuevo reabre una conversacion resuelta; pendiente se mantiene", () => {
  assert.equal(statusAfterInbound("RESOLVED"), "OPEN");
  assert.equal(statusAfterInbound("PENDING"), "PENDING");
  assert.equal(statusAfterInbound("OPEN"), "OPEN");
});

test("etiquetas: sin duplicados, recortadas y con tope", () => {
  assert.deepEqual(normalizeTags([" Reclamo ", "reclamo", "", 3, "Precio"]), ["Reclamo", "Precio"]);
  assert.equal(normalizeTags(Array.from({ length: 20 }, (_v, i) => `t${i}`)).length, 8);
});

test("adjuntos: tipos y tamanos por canal, tope del servidor y firma del archivo", () => {
  const MB = 1024 * 1024;
  assert.equal(validateOutboundAttachment("WHATSAPP", "image/jpeg", 2 * MB, 50 * MB).ok, true);
  assert.equal(validateOutboundAttachment("WHATSAPP", "image/jpeg", 6 * MB, 50 * MB).ok, false, "WhatsApp: fotos hasta 5 MB");
  assert.equal(validateOutboundAttachment("WHATSAPP", "application/pdf", 20 * MB, 50 * MB).ok, true);
  assert.equal(validateOutboundAttachment("WHATSAPP", "application/pdf", 20 * MB, 4 * MB).ok, false, "tope del servidor");
  assert.equal(validateOutboundAttachment("INSTAGRAM", "application/pdf", 1000, 50 * MB).ok, false, "Instagram no admite documentos");
  assert.equal(validateOutboundAttachment("MESSENGER", "application/pdf", 1000, 50 * MB).ok, true);
  assert.equal(validateOutboundAttachment("MESSENGER", "application/x-msdownload", 1000, 50 * MB).ok, false);
  assert.equal(sniffMatchesMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true);
  assert.equal(sniffMatchesMime(Buffer.from("<html>"), "image/jpeg"), false);
  assert.equal(sniffMatchesMime(Buffer.from("MZ\x90\x00"), "text/plain"), false);
});

// ---------- Modo prototipo aislado ----------

test("modo prototipo: siembra solo en el almacen de ejemplo; el real queda vacio", async () => {
  const dbs = freshStores();
  env.CRM_DEMO_MODE = "1";
  const list = await MetaChatService.listConversations("clinic-demo", "u-camila");
  assert.equal(list.store, "demo");
  assert.equal(list.items.length, 8);
  assert.equal((await rows(dbs.real, "meta_chat_conversations")).length, 0);
  assert.equal((await rows(dbs.real, "meta_chat_messages")).length, 0);
  // Quien abre la bandeja queda con conversaciones "Mias".
  assert.ok(list.tabs.mine >= 3);
  // Segunda carga no vuelve a sembrar.
  assert.equal((await MetaChatService.listConversations("clinic-demo", "u-camila")).items.length, 8);
  delete env.CRM_DEMO_MODE;
});

test("modo prototipo: el webhook de Meta sigue escribiendo en el almacen real, nunca en el de ejemplo", async () => {
  const dbs = freshStores();
  env.CRM_DEMO_MODE = "1";
  await MetaChatService.listConversations("clinic-demo", "u-camila");
  const before = (await rows(dbs.demo, "meta_chat_messages")).length;
  const resolver: MetaRouteResolver = async () => ({ connectionId: "c1", clinicId: "clinic-demo", channel: "WHATSAPP", phoneNumberId: "111" });
  const payload = {
    object: "whatsapp_business_account",
    entry: [{ id: "900", changes: [{ field: "messages", value: { metadata: { phone_number_id: "111" }, contacts: [{ profile: { name: "Real" }, wa_id: "56911111111" }], messages: [{ from: "56911111111", id: "wamid.REAL1", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "mensaje real" } }] } }] }],
  };
  const result = await processMetaWebhook(payload, resolver, async () => {});
  assert.equal(result.ingested, 1);
  assert.equal((await rows(dbs.real, "meta_chat_messages", { text: "mensaje real" })).length, 1);
  assert.equal((await rows(dbs.demo, "meta_chat_messages")).length, before);
  assert.equal((await rows(dbs.demo, "meta_chat_messages", { text: "mensaje real" })).length, 0);
  delete env.CRM_DEMO_MODE;
});

async function demoConversation(name: string) {
  const list = await MetaChatService.listConversations("clinic-demo", "u-camila");
  const found = list.items.find((item) => item.contact.displayName === name);
  assert.ok(found, name);
  return found;
}

test("estado y asignacion: mensajes de sistema; no se asigna a alguien fuera del equipo", async () => {
  const dbs = freshStores();
  env.CRM_DEMO_MODE = "1";
  const conv = await demoConversation("Josefa Muñoz");
  const updated = await MetaChatService.updateConversation({ clinicId: "clinic-demo", userId: "u-camila", conversationId: conv.id, status: "RESOLVED", assignedToUserId: "u-ignacio" });
  assert.equal(updated.status, "RESOLVED");
  assert.equal(updated.assignedToLabel, "Ignacio Pérez");
  const system = (await rows(dbs.demo, "meta_chat_messages", { conversationId: new ObjectId(conv.id), direction: "SYSTEM" })).map((row) => row.text);
  assert.ok(system.includes("Camila Rojas marcó la conversación como Resuelta"));
  assert.ok(system.includes("Camila Rojas asignó la conversación a Ignacio Pérez"));
  await assert.rejects(
    MetaChatService.updateConversation({ clinicId: "clinic-demo", userId: "u-camila", conversationId: conv.id, assignedToUserId: "intruso" }),
    /no es parte del equipo/
  );
  // Otra sede no puede tocar la conversacion.
  await assert.rejects(MetaChatService.updateConversation({ clinicId: "clinic-otra", userId: "u-camila", conversationId: conv.id, status: "OPEN" }), /acceso/);
  // Un mensaje del contacto reabre la conversacion resuelta.
  await MetaChatService.simulateInbound("clinic-demo", "u-camila", conv.id, "una pregunta mas");
  const reopened = (await MetaChatService.listMessages("clinic-demo", "u-camila", conv.id)).conversation;
  assert.equal(reopened.status, "OPEN");
  delete env.CRM_DEMO_MODE;
});

test("notas internas: se guardan como sistema, sin cambiar estado ni aparecer para otra sede", async () => {
  freshStores();
  env.CRM_DEMO_MODE = "1";
  try {
    const conversation = await demoConversation("Josefa Muñoz");
    const note = "Volver a llamar el lunes.";
    await MetaChatService.addInternalNote("clinic-demo", "u-camila", conversation.id, note);
    const history = await MetaChatService.listMessages("clinic-demo", "u-camila", conversation.id);
    const saved = history.items.find((item) => item.text.includes(note));
    assert.equal(saved?.direction, "SYSTEM");
    assert.match(saved?.text ?? "", /Nota interna · Camila Rojas/);
    assert.equal(history.conversation.status, conversation.status);
    assert.equal(history.conversation.waitingReply, conversation.waitingReply);
    await assert.rejects(MetaChatService.addInternalNote("clinic-otra", "u-camila", conversation.id, note), /acceso/);
  } finally {
    delete env.CRM_DEMO_MODE;
  }
});

test("envio simulado: queda enviado y los estados avanzan a entregado y leido; responder toma la conversacion", async () => {
  freshStores();
  env.CRM_DEMO_MODE = "1";
  const conv = await demoConversation("Catalina Vera");
  assert.equal(conv.assignedToUserId, null);
  const item = await MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-valentina", conversationId: conv.id, text: "Hola Catalina", clientMessageId: "cli-000001" });
  assert.equal(item.status, "SENT");
  const again = await MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-valentina", conversationId: conv.id, text: "Hola Catalina", clientMessageId: "cli-000001" });
  assert.equal(again.id, item.id);
  const after = (await MetaChatService.listMessages("clinic-demo", "u-valentina", conv.id)).conversation;
  assert.equal(after.assignedToUserId, "u-valentina");

  const sentAt = new Date("2026-11-17T12:00:00Z");
  const base = { status: "SENT" as const, demoSentAt: sentAt, template: null };
  assert.equal(demoStatusAt(base, new Date(sentAt.getTime() + 500)), "SENT");
  assert.equal(demoStatusAt(base, new Date(sentAt.getTime() + DEMO_DELIVERED_AFTER_MS)), "DELIVERED");
  assert.equal(demoStatusAt(base, new Date(sentAt.getTime() + DEMO_READ_AFTER_MS)), "READ");
  assert.equal(demoStatusAt({ ...base, template: { name: "x", language: "es" } }, new Date(sentAt.getTime() + DEMO_READ_AFTER_MS)), "DELIVERED");
  delete env.CRM_DEMO_MODE;
});

test("ventana vencida: el texto libre se bloquea y la plantilla aprobada se envia", async () => {
  freshStores();
  env.CRM_DEMO_MODE = "1";
  const conv = await demoConversation("Hernán Castro");
  await assert.rejects(MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-camila", conversationId: conv.id, text: "hola" }), (error: Error & { code?: string }) => error.code === "WINDOW_CLOSED");
  const item = await MetaChatService.sendTemplate({ clinicId: "clinic-demo", userId: "u-camila", conversationId: conv.id, templateName: "presupuesto_listo", language: "es", params: ["Hernán", "10 sesiones"] });
  assert.equal(item.templateName, "presupuesto_listo");
  await assert.rejects(
    MetaChatService.sendTemplate({ clinicId: "clinic-demo", userId: "u-camila", conversationId: conv.id, templateName: "codigo_verificacion", language: "es", params: ["123456"] }),
    /autenticación/
  );
  delete env.CRM_DEMO_MODE;
});

// ---------- IA ----------

function demoContext() {
  const now = new Date();
  const { conversations, messages } = buildDemoSeed({ clinicId: "c", now, team: TEAM });
  const map = (doc: MetaConversationDoc) => ({
    id: (doc._id as ObjectId).toHexString(),
    channel: doc.channel,
    status: doc.status,
    unreadCount: doc.unreadCount,
    lastMessageText: doc.lastMessageText,
    lastMessageAt: doc.lastMessageAt?.toISOString() ?? null,
    lastDirection: doc.lastDirection ?? null,
    windowExpiresAt: null,
    lastInboundAt: doc.lastInboundAt?.toISOString() ?? null,
    waitingReply: doc.status !== "RESOLVED" && doc.lastDirection === "INBOUND",
    assignedToUserId: doc.assignedToUserId,
    assignedToLabel: doc.assignedToLabel,
    tags: doc.tags ?? [],
    patientId: doc.patientId ?? null,
    contact: doc.contact,
  });
  const mapMessage = (doc: MetaMessageDoc) => ({
    id: new ObjectId().toHexString(),
    conversationId: doc.conversationId.toHexString(),
    channel: doc.channel,
    direction: doc.direction,
    senderType: doc.senderType,
    senderUserId: doc.senderUserId,
    senderLabel: doc.senderLabel,
    text: doc.text,
    status: doc.status,
    errorMessage: null,
    templateName: doc.template?.name ?? null,
    attachments: doc.attachments.map((a, index) => ({ index, type: a.type, mimeType: a.mimeType, name: a.name, size: a.size ?? null, durationSec: null, viewable: true })),
    createdAt: doc.createdAt.toISOString(),
  });
  return buildAssistantContext(
    conversations.map((conversation) => ({
      conversation: map(conversation),
      messages: messages.filter((m) => m.conversationId.equals(conversation._id as ObjectId)).map(mapMessage),
    })),
    now
  );
}

test("IA simulada: responde con datos reales de la bandeja y cita las conversaciones", () => {
  const context = demoContext();
  const prices = answerSimulated("¿Quién preguntó por precios esta semana?", context);
  const names = prices.citations.map((c) => c.contactName);
  assert.ok(names.includes("Josefa Muñoz") && names.includes("Catalina Vera"), names.join(","));
  assert.equal(prices.simulated, true);

  const complaints = answerSimulated("¿Qué reclamos hay abiertos?", context);
  assert.deepEqual(complaints.citations.map((c) => c.contactName), ["Rodrigo Valdés"]);

  const summary = answerSimulated("resume la conversación con Francisca", context);
  assert.match(summary.answer, /Francisca Lagos/);
  assert.match(summary.answer, /pendiente/);

  const waiting = answerSimulated("¿Qué pacientes están esperando respuesta?", context);
  assert.ok(waiting.citations.some((c) => c.contactName === "Josefa Muñoz"));
  assert.ok(!waiting.citations.some((c) => c.contactName === "Diego Morales"), "resuelta no espera respuesta");

  const window = answerSimulated("¿qué chats tienen la ventana vencida?", context);
  assert.deepEqual(window.citations.map((c) => c.contactName), ["Hernán Castro"]);

  // Determinista.
  assert.deepEqual(answerSimulated("¿Quién preguntó por precios esta semana?", context), prices);
});

test("IA con Gemini: el contexto va seudonimizado (sin nombres ni telefonos) y las referencias vuelven a nombres", () => {
  const context = demoContext();
  const transcript = buildPseudonymizedTranscript(context);
  for (const conversation of context.conversations) assert.equal(transcript.includes(conversation.contactName), false, conversation.contactName);
  assert.equal(/0000 01\d\d/.test(transcript), false);
  assert.equal(transcript.includes("Camila Rojas"), false, "nombres del equipo tampoco");
  assert.match(transcript, /\[C1\] canal=/);
  const back = mapBack({ answer: "Preguntaron por precios [C1] y [C7].", citations: [{ ref: "C1", excerpt: "¿Cuánto cuesta?" }] }, context, "modelo");
  assert.match(back.answer, new RegExp(context.conversations[0].contactName));
  assert.equal(back.citations.length, 2);
});

test("IA: elige proveedor y bloquea Gemini con chats reales sin confirmar plan de pago", () => {
  const demo = chooseAssistantProvider({}, true);
  assert.ok("provider" in demo && demo.provider.name === "simulado");
  const noKey = chooseAssistantProvider({}, false);
  assert.ok("error" in noKey && noKey.code === "AI_NOT_CONFIGURED");
  const freeTier = chooseAssistantProvider({ GEMINI_API_KEY: "k" }, false);
  assert.ok("error" in freeTier && freeTier.code === "AI_PAID_PLAN_REQUIRED");
  const paid = chooseAssistantProvider({ GEMINI_API_KEY: "k", CRM_AI_PATIENT_DATA_OK: "1" }, false);
  assert.ok("provider" in paid && paid.provider.name === "gemini");
  const forced = chooseAssistantProvider({ CRM_AI_PROVIDER: "simulado" }, false);
  assert.ok("provider" in forced && forced.provider.name === "simulado");
});

test("IA: limite por usuario por minuto", () => {
  resetAssistantLimitsForTests();
  const now = Date.now();
  for (let i = 0; i < ASSISTANT_LIMITS.perUserPerMinute; i++) checkAssistantLimits("c", "u", now + i);
  assert.throws(() => checkAssistantLimits("c", "u", now + 100), /muchas preguntas/);
  assert.doesNotThrow(() => checkAssistantLimits("c", "u", now + 61_000));
  resetAssistantLimitsForTests();
});

// ---------- 2.4: cupo de WhatsApp en la bandeja ----------

test("Cupo de WhatsApp: la bandeja cuenta cada envío y, sin cobro extra, avisa antes de enviar", async () => {
  freshStores();
  delete env.CRM_DEMO_MODE;
  const quota = memoryQuota({ included: 2, overageEnabled: false });
  setWhatsAppQuotaForTests(quota);
  const sent: string[] = [];
  const ctx: SendContext = { channel: "WHATSAPP", phoneNumberId: "2000000000000001", token: "t", connection: null };
  setTransportForTests({
    ...realTransport,
    kind: "real",
    resolveSender: async () => ctx,
    sendText: async (_c, _to, text) => {
      sent.push(text);
      return `wamid.Q${sent.length}`;
    },
  });
  try {
    const saved = await MetaChatService.ingestInboundMessage({ clinicId: "clinic-demo", channel: "WHATSAPP", externalUserId: "56900000999", displayName: "Paciente Cupo", phone: "56900000999", text: "Hola", externalMessageId: "wamid.in.q1" });
    const conversationId = saved.item.conversationId;
    await MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-camila", conversationId, text: "Uno" });
    await MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-camila", conversationId, text: "Dos" });
    assert.equal((await quota.status("clinic-demo")).sent, 2);
    await assert.rejects(
      MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-camila", conversationId, text: "Tres" }),
      (error: Error & { code?: string; status?: number }) => error.code === "QUOTA_REACHED" && error.status === 402 && /cupo/.test(error.message)
    );
    assert.deepEqual(sent, ["Uno", "Dos"], "el tercero no llega a Meta");
    assert.deepEqual(quota.alerts.map((a) => a.threshold), [80, 100]);
    // Con cobro extra, sigue enviando y queda el exceso.
    quota.state.overageEnabled = true;
    await MetaChatService.sendMessage({ clinicId: "clinic-demo", userId: "u-camila", conversationId, text: "Tres" });
    assert.equal((await quota.status("clinic-demo")).overage, 1);
  } finally {
    setTransportForTests(null);
    setWhatsAppQuotaForTests(memoryQuota({ included: 1000, overageEnabled: true }));
  }
});

// ---------- 2.2: plantillas con botones, ciclo completo contra el Graph falso ----------

test("Plantillas: envío a aprobación con botones, cambio de estado por webhook, envío y respuesta por botón (Graph falso)", async () => {
  const { whatsappMessagePayload, startFakeGraph } = await loadFake();
  const fake = await startFakeGraph({ port: 4014 });
  env.META_GRAPH_BASE_URL = fake.url;
  const dbs = freshStores();
  delete env.CRM_DEMO_MODE;
  try {
    const { exchangeCodeForToken, createMessageTemplate, sendWhatsAppTemplateMessage } = await import("../src/server/chat-meta/metaGraph");
    const { catalogByKey, metaTemplateComponents, TEMPLATE_CATALOG, templateProblems } = await import("../src/server/messaging/catalog");
    const { reminderButtonPayload } = await import("../src/lib/messaging/reminderButtons");

    // Todo el catálogo cumple las reglas de Meta y es UTILITY.
    for (const t of TEMPLATE_CATALOG) assert.deepEqual(templateProblems(t), [], t.key);
    assert.ok(TEMPLATE_CATALOG.every((t) => t.category === "UTILITY"));
    for (const key of ["recordatorio_cita", "confirmacion_cita", "cita_cancelada", "oferta_lista_espera", "enlace_pago"]) assert.ok(catalogByKey(key), key);

    const user = await exchangeCodeForToken({ appId: fake.appId, appSecret: fake.appSecret, code: "FAKE_CODE_A" });
    const wabaId = "1000000000000001";
    const phoneNumberId = "2000000000000001";
    const reminder = catalogByKey("recordatorio_cita")!;
    assert.deepEqual(reminder.buttons?.map((b) => b.text), ["Confirmar", "Cancelar"]);

    // 1) Envío a aprobación: queda PENDING y no se puede usar todavía.
    const created = await createMessageTemplate(wabaId, user.accessToken, { name: reminder.name, category: reminder.category, language: reminder.language, components: metaTemplateComponents(reminder) });
    assert.equal(created.status, "PENDING");
    const payloads = reminder.buttons!.map((b) => reminderButtonPayload(b.action, "pat_0000000001"));
    const send = () => sendWhatsAppTemplateMessage({ phoneNumberId, token: user.accessToken, to: "56900000101", name: reminder.name, language: reminder.language, bodyParameters: reminder.example, quickReplyPayloads: payloads });
    await assert.rejects(send(), /no existe o no esta aprobada/);

    // 2) Meta la aprueba y avisa por webhook: el evento se entiende.
    await fetch(`${fake.url}/__control/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: reminder.name }) });
    const statusEvent = parseMetaWebhook({
      object: "whatsapp_business_account",
      entry: [{ id: wabaId, changes: [{ field: "message_template_status_update", value: { event: "APPROVED", message_template_name: reminder.name, message_template_language: "es", reason: "NONE" } }] }],
    });
    assert.deepEqual(statusEvent.templateEvents.map((e) => [e.name, e.event]), [[reminder.name, "APPROVED"]]);

    // 3) Uso: se envía con las variables y los dos botones.
    assert.match(String(await send()), /^wamid\.FAKE/);

    // 4) El paciente aprieta «Confirmar»: el webhook trae el payload y se atiende como botón (sin respuesta automática extra).
    const seen: Array<{ payload: string; fromPhone: string | null }> = [];
    let autoReplies = 0;
    const resolver: MetaRouteResolver = async (target) =>
      target.kind === "WHATSAPP" && target.phoneNumberId === phoneNumberId ? { connectionId: "wa", clinicId: "clinic-demo", channel: "WHATSAPP", phoneNumberId } : null;
    const result = await processMetaWebhook(
      whatsappMessagePayload({ wabaId, phoneNumberId, from: "56900000101", text: "Confirmar", id: "wamid.btn1", buttonPayload: payloads[0] }),
      resolver,
      async () => {},
      async () => {
        autoReplies += 1;
      },
      undefined,
      undefined,
      async (input) => {
        seen.push({ payload: input.payload, fromPhone: input.fromPhone });
        return true;
      }
    );
    assert.equal(result.ingested, 1);
    assert.deepEqual(seen, [{ payload: "zc:c:pat_0000000001", fromPhone: "56900000101" }]);
    assert.equal(autoReplies, 0, "el botón de cita no dispara además la respuesta automática");
    const saved = (await rows(dbs.real, "meta_chat_messages", { externalMessageId: "wamid.btn1" }))[0] as { text: string };
    assert.equal(saved.text, "Confirmar", "el botón queda en la bandeja como texto");
  } finally {
    delete env.META_GRAPH_BASE_URL;
    await fake.close();
  }
});

// ---------- Instagram y Messenger contra el Graph falso ----------

// 2.1: lo que docs/CRM-MENSAJERIA.md marcaba NO VERIFICADO, ahora contra el Graph falso: Instagram se gestiona con el
// token de la página vinculada (la cuenta de Instagram no tiene token propio) y sus adjuntos se suben por
// /me/message_attachments antes de enviarse por id. Falta confirmarlo contra Meta real con la sede piloto.
test("Instagram por la página vinculada: texto y adjunto con el token de la página (Graph falso)", async () => {
  const { FAKE_PAGES, startFakeGraph } = await loadFake();
  const fake = await startFakeGraph({ port: 4013 });
  env.META_GRAPH_BASE_URL = fake.url;
  try {
    const { exchangeCodeForToken, listUserPages } = await import("../src/server/chat-meta/metaGraph");
    const user = await exchangeCodeForToken({ appId: fake.appId, appSecret: fake.appSecret, code: `FAKE_PAGE_CODE_ONE_${randomBytes(3).toString("hex")}` });
    const pages = await listUserPages(user.accessToken);
    const linked = pages.find((p: { id: string }) => p.id === FAKE_PAGES.A.id) as { accessToken: string; instagram?: { id: string } | null } | undefined;
    assert.ok(linked, "la página con Instagram aparece en /me/accounts");
    assert.equal(linked.instagram?.id ?? FAKE_PAGES.A.instagram.id, FAKE_PAGES.A.instagram.id);

    const ig: SendContext = { channel: "INSTAGRAM", phoneNumberId: null, token: linked.accessToken, connection: null };
    const textId = await realTransport.sendText(ig, "7100000000000009", "Hola desde Instagram");
    assert.match(String(textId), /^m_FAKE/);
    const media = await realTransport.sendMedia(ig, "7100000000000009", { kind: "image", bytes: Buffer.from([0xff, 0xd8, 0xff]), mimeType: "image/jpeg", filename: "indicaciones.jpg", caption: "Tus indicaciones" });
    assert.match(String(media.externalMessageId), /^m_FAKE/);
    assert.equal(media.mediaId, null, "Instagram no usa id de medio de WhatsApp");

    const calls = fake.state().calls.map((c: { method: string; path: string }) => `${c.method} ${c.path}`);
    assert.equal(calls.filter((c: string) => c === "POST me/message_attachments").length, 1, "el archivo se sube una vez");
    assert.equal(calls.filter((c: string) => c === "POST me/messages").length, 3, "texto + adjunto + pie de foto (Instagram no tiene pie)");
  } finally {
    delete env.META_GRAPH_BASE_URL;
    await fake.close();
  }
});

test("Messenger e Instagram: entrada por webhook, envio por Graph, adjuntos y acuses (Graph falso)", async () => {
  const { FAKE_PAGES, messagingPayload, messagingReceiptPayload, startFakeGraph } = await loadFake();
  const fake = await startFakeGraph({ port: 4011 });
  env.META_GRAPH_BASE_URL = fake.url;
  const dbs = freshStores();
  delete env.CRM_DEMO_MODE;
  try {
    // Token de pagina real del Graph falso (canje de code y /me/accounts).
    const { exchangeCodeForToken, listUserPages } = await import("../src/server/chat-meta/metaGraph");
    const user = await exchangeCodeForToken({ appId: fake.appId, appSecret: fake.appSecret, code: `FAKE_PAGE_CODE_${randomBytes(3).toString("hex")}` });
    const pages = await listUserPages(user.accessToken);
    assert.deepEqual(pages.map((p: { id: string }) => p.id), [FAKE_PAGES.A.id, FAKE_PAGES.B.id]);
    const pageA = pages[0];

    const resolver: MetaRouteResolver = async (target) => {
      if (target.kind === "MESSENGER" && target.pageId === FAKE_PAGES.A.id) return { connectionId: "fb", clinicId: "clinic-demo", channel: "MESSENGER", phoneNumberId: null };
      if (target.kind === "INSTAGRAM" && target.accountId === FAKE_PAGES.A.instagram.id) return { connectionId: "ig", clinicId: "clinic-demo", channel: "INSTAGRAM", phoneNumberId: null };
      return null;
    };
    const fbIn = await processMetaWebhook(messagingPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: "6100000000000001", mid: "m_in_1", text: "Hola por Messenger" }), resolver, async () => {});
    const igIn = await processMetaWebhook(
      messagingPayload({ object: "instagram", accountId: FAKE_PAGES.A.instagram.id, senderId: "7100000000000001", mid: "ig_in_1", attachmentUrl: `${fake.url}/__cdn/foto.jpg` }),
      resolver,
      async () => {}
    );
    const unknown = await processMetaWebhook(messagingPayload({ object: "page", accountId: FAKE_PAGES.B.id, senderId: "6100000000000002", mid: "m_in_2", text: "pagina no conectada" }), resolver, async () => {});
    assert.equal(fbIn.ingested, 1);
    assert.equal(igIn.ingested, 1);
    assert.deepEqual([unknown.ingested, unknown.ignored], [0, 1]);

    const igMessage = (await rows(dbs.real, "meta_chat_messages", { externalMessageId: "ig_in_1" }))[0] as { attachments: Array<{ url: string; type: string }> };
    assert.equal(igMessage.attachments[0].type, "image");
    const media = await downloadMessagingMedia(igMessage.attachments[0].url);
    assert.equal(media.mimeType, "image/jpeg");
    await assert.rejects(downloadMessagingMedia("https://evil.example.com/x.jpg"), /servidor de Meta/);

    // Respuesta por Messenger con el token de la pagina.
    const ctx: SendContext = { channel: "MESSENGER", phoneNumberId: null, token: pageA.accessToken, connection: null };
    const mid = await realTransport.sendText(ctx, "6100000000000001", "Hola, te ayudamos");
    assert.match(String(mid), /^m_FAKE/);
    const sent = await realTransport.sendMedia(ctx, "6100000000000001", { kind: "document", bytes: Buffer.from("%PDF-1.4"), mimeType: "application/pdf", filename: "orden.pdf", caption: "Tu orden" });
    assert.match(String(sent.externalMessageId), /^m_FAKE/);
    const calls = fake.state().calls.map((c: { method: string; path: string }) => `${c.method} ${c.path}`);
    assert.ok(calls.includes("POST me/message_attachments"));
    assert.equal(calls.filter((c: string) => c === "POST me/messages").length, 3, "texto + adjunto + pie de foto");

    // Acuses: entregado por id y leido por marca de tiempo.
    const conversation = (await rows(dbs.real, "meta_chat_conversations", { channel: "MESSENGER" }))[0] as { _id: ObjectId };
    await (dbs.real.collection("meta_chat_messages") as unknown as { insertOne(d: object): Promise<unknown> }).insertOne({
      conversationId: conversation._id, clinicId: "clinic-demo", channel: "MESSENGER", direction: "OUTBOUND", senderType: "USER", status: "SENT",
      externalMessageId: mid, text: "Hola, te ayudamos", createdAt: new Date(Date.now() - 1000), attachments: [], rawPayload: null,
    });
    await processMetaWebhook(messagingReceiptPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: "6100000000000001", kind: "delivery", mids: [mid] }), resolver, async () => {});
    assert.equal(((await rows(dbs.real, "meta_chat_messages", { externalMessageId: mid }))[0] as { status: string }).status, "DELIVERED");
    await processMetaWebhook(messagingReceiptPayload({ object: "page", accountId: FAKE_PAGES.A.id, senderId: "6100000000000001", kind: "read", watermark: Date.now() }), resolver, async () => {});
    assert.equal(((await rows(dbs.real, "meta_chat_messages", { externalMessageId: mid }))[0] as { status: string }).status, "READ");

    // WhatsApp: subida del archivo y envio por id.
    const waUser = await exchangeCodeForToken({ appId: fake.appId, appSecret: fake.appSecret, code: "FAKE_CODE_A" });
    const waCtx: SendContext = { channel: "WHATSAPP", phoneNumberId: "2000000000000001", token: waUser.accessToken, connection: null };
    const waSent = await realTransport.sendMedia(waCtx, "56900000101", { kind: "image", bytes: Buffer.from([0xff, 0xd8, 0xff]), mimeType: "image/jpeg", filename: "foto.jpg", caption: "Mira" });
    assert.match(String(waSent.mediaId), /^31/);
    assert.match(String(waSent.externalMessageId), /^wamid\.FAKE/);
  } finally {
    delete env.META_GRAPH_BASE_URL;
    await fake.close();
  }
});

test("webhook de Messenger: echo propio ignorado y adjunto con URL guardado", () => {
  const parsed = parseMetaWebhook({
    object: "page",
    entry: [{ id: "123", messaging: [
      { sender: { id: "123" }, recipient: { id: "999" }, timestamp: Date.now(), message: { mid: "e1", text: "echo", is_echo: true } },
      { sender: { id: "999" }, recipient: { id: "123" }, timestamp: Date.now(), message: { mid: "a1", attachments: [{ type: "file", payload: { url: "https://cdn.fbsbx.com/x.pdf" } }] } },
    ] }],
  });
  assert.equal(parsed.inbound.length, 1);
  assert.equal(parsed.inbound[0].media?.kind, "document");
  assert.equal(parsed.inbound[0].media?.url, "https://cdn.fbsbx.com/x.pdf");
});

test("plazo de respuesta: límite exacto, respuesta resuelta y conversación sin espera", async () => {
  const { isReplyOverdue } = await import("../src/domain/messaging/inboxRules");
  const waiting = { status: "OPEN" as const, waitingReply: true, lastInboundAt: "2026-11-28T12:00:00.000Z" };
  assert.equal(isReplyOverdue(waiting, 15, Date.parse("2026-11-28T12:14:59.999Z")), false);
  const cutoff = Date.parse("2026-11-28T12:15:00.000Z");
  assert.equal(isReplyOverdue(waiting, 15, cutoff), true);
  assert.equal(isReplyOverdue({ ...waiting, status: "RESOLVED" }, 15, cutoff), false);
  assert.equal(isReplyOverdue({ ...waiting, waitingReply: false }, 15, cutoff), false);
});

test("las prioridades del inicio coinciden con la bandeja y devuelven solo cifras", async () => {
  freshStores();
  env.CRM_DEMO_MODE = "1";
  try {
    const { isReplyOverdue } = await import("../src/domain/messaging/inboxRules");
    const inbox = await MetaChatService.listConversations("clinic-demo", "u-camila");
    const now = Date.now();
    const target = 15;
    const summary = await MetaChatService.priorityCounts("clinic-demo", "u-camila", target, now);
    assert.deepEqual(summary, {
      waiting: inbox.items.filter((item) => item.waitingReply).length,
      late: inbox.items.filter((item) => isReplyOverdue(item, target, now)).length,
      target,
    });
  } finally {
    delete env.CRM_DEMO_MODE;
  }
});

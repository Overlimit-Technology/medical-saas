// F-069: el asistente de reservas con IA en el chat del sitio. Sin base de datos, sin Mongo real, sin IA real y sin Meta.
// Ejecutar: npx tsx --test tests/webChatAssistant.test.ts
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { InMemoryChatDb } from "../src/server/chat-meta/testing/inMemoryMongo";
import { setChatDbForTests } from "../src/server/chat-meta/chatStore";
import { MetaChatService, resetInboxIndexesForTests } from "../src/server/chat-meta/MetaChatService";
import { setInboxDirectoryForTests, type InboxDirectory } from "../src/server/chat-meta/inboxDirectory";
import { setTransportForTests, realTransport, type MessagingTransport } from "../src/server/chat-meta/transport";
import {
  composeAssistantReply,
  HUMAN_QUIET_MS,
  maybeAssistantReply,
  resetWebChatAssistantLimitForTests,
  setWebChatAssistantDepsForTests,
} from "../src/server/webchat/webChatAssistant";
import type { AssistantMessage, AssistantResult } from "../src/server/ai/features/bookingAssistant";

const CLINIC = "clinic-demo";
const directory: InboxDirectory = {
  async ensureAccess(clinicId, userId) {
    if (clinicId !== CLINIC || userId !== "u-camila") throw new Error("No tienes acceso a la sede actual.");
  },
  async userLabel() {
    return "Camila Rojas";
  },
  async listTeam() {
    return [{ id: "u-camila", name: "Camila Rojas", role: "Secretaría", initials: "CR" }];
  },
};
const noMeta = new Proxy(realTransport, {
  get(_target, prop) {
    if (prop === "kind") return "real";
    if (prop === "then") return undefined;
    return () => {
      throw new Error(`No debía llamar a Meta (${String(prop)})`);
    };
  },
}) as MessagingTransport;

const CLINIC_INFO = { clinicId: CLINIC, name: "Clínica Sol", address: null, phone: "+56 2 2222 2222", openingTime: "09:00", closingTime: "19:00", slotMinutes: 30 };
const BOOK: AssistantResult = {
  reply: "¡Claro! Estas son las horas con kinesiología.",
  intent: "BOOK",
  slots: [
    { doctorId: "d1", doctorName: "Pedro Soto", date: "2026-12-24", time: "10:00", startAt: "", endAt: "" },
    { doctorId: "d1", doctorName: "Pedro Soto", date: "2026-12-28", time: "16:30", startAt: "", endAt: "" },
  ],
  filters: { doctorId: "d1", date: null, partOfDay: "ANY" },
};

let calls: Array<{ messages: AssistantMessage[]; allowSlots: boolean }> = [];
let leads: Array<{ visitor: { displayName: string; email: string | null }; request: string }> = [];
let result: AssistantResult = BOOK;
let enabled = true;
let bookingUrl: string | null = "https://app.zensya.cl/reservar/sol";
let now = Date.now();

before(() => {
  setInboxDirectoryForTests(directory);
  setTransportForTests(noMeta);
  setWebChatAssistantDepsForTests({
    loadConfig: async () => (enabled ? { clinic: CLINIC_INFO, bookingUrl } : null),
    run: async (input) => {
      calls.push({ messages: input.messages, allowSlots: input.allowSlots });
      return result;
    },
    ensureLead: async (input) => {
      leads.push({ visitor: input.visitor, request: input.request });
      return { id: "lead-1", created: leads.length === 1 };
    },
    now: () => now,
  });
});
after(() => {
  setInboxDirectoryForTests(null);
  setChatDbForTests("real", null);
  setTransportForTests(null);
  setWebChatAssistantDepsForTests(null);
});
beforeEach(() => {
  setChatDbForTests("real", new InMemoryChatDb());
  resetInboxIndexesForTests();
  resetWebChatAssistantLimitForTests();
  calls = [];
  leads = [];
  result = BOOK;
  enabled = true;
  bookingUrl = "https://app.zensya.cl/reservar/sol";
  now = Date.now();
});

async function visitor(text: string, visitorId = "v1") {
  return MetaChatService.ingestWebMessage({ clinicId: CLINIC, visitorId, displayName: "Ana", email: "ana@correo.cl", phone: null, text });
}

test("texto: respuesta, horas con día y profesional, y enlace solo al querer reservar", () => {
  const text = composeAssistantReply(BOOK, "https://app.zensya.cl/reservar/sol");
  assert.match(text, /^¡Claro!/);
  assert.match(text, /• jue 24-12 a las 10:00 con Pedro Soto/);
  assert.match(text, /• lun 28-12 a las 16:30 con Pedro Soto/);
  assert.match(text, /Reserva aquí: https:\/\/app\.zensya\.cl\/reservar\/sol$/);
  const info = composeAssistantReply({ reply: "Estamos en Av. Siempre Viva 123.", intent: "INFO", slots: [] }, "https://x");
  assert.equal(info, "Estamos en Av. Siempre Viva 123.");
});

test("responde en el chat del sitio, queda como «Asistente virtual» y lleva la conversación", async () => {
  const saved = await visitor("¿Tienen hora con kine esta semana?");
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), true);
  const seen = await MetaChatService.webVisitorMessages(CLINIC, "v1", null);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].author, "Asistente virtual");
  assert.match(seen[1].text, /Reserva aquí/);
  assert.deepEqual(calls[0].messages, [{ role: "user", text: "¿Tienen hora con kine esta semana?" }]);
  assert.equal(calls[0].allowSlots, true);

  // Sigue contestando el siguiente mensaje (no tiene el tope de 10 minutos de la respuesta automática) y ve el historial.
  await visitor("¿Y en la tarde?");
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), true);
  assert.deepEqual(calls[1].messages.map((m) => m.role), ["user", "assistant", "user"]);
});

test("se calla si alguien del equipo respondió hace poco, y vuelve después de 30 minutos", async () => {
  const saved = await visitor("Hola");
  await MetaChatService.sendMessage({ clinicId: CLINIC, userId: "u-camila", conversationId: saved.conversationId, text: "¡Hola Ana! Te ayudo yo." });
  await visitor("Gracias, ¿hay hora el lunes?");
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), false);
  assert.equal(calls.length, 0);
  now += HUMAN_QUIET_MS + 1000;
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), true);
});

test("apagado no hace nada; sin reserva en línea responde sin ofrecer horas ni enlace", async () => {
  enabled = false;
  const saved = await visitor("Hola");
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), false);
  assert.equal((await MetaChatService.webVisitorMessages(CLINIC, "v1", null)).length, 1);

  enabled = true;
  bookingUrl = null;
  assert.equal(await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId }), true);
  assert.equal(calls[0].allowSlots, false);
  const seen = await MetaChatService.webVisitorMessages(CLINIC, "v1", null);
  assert.doesNotMatch(seen[1].text, /Reserva aquí/);
});

test("si quiere una hora queda como interesado; si solo pregunta, no", async () => {
  const visitorData = { displayName: "Ana", email: "ana@correo.cl", phone: null };
  const saved = await visitor("¿Tienen hora el jueves?");
  await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId, visitor: visitorData });
  assert.equal(leads.length, 1);
  assert.equal(leads[0].visitor.email, "ana@correo.cl");
  assert.equal(leads[0].request, "¿Tienen hora el jueves?");

  result = { reply: "Estamos en el centro.", intent: "INFO", slots: [], filters: BOOK.filters };
  await visitor("¿Dónde quedan?");
  await maybeAssistantReply({ clinicId: CLINIC, conversationId: saved.conversationId, visitor: visitorData });
  assert.equal(leads.length, 1);
});

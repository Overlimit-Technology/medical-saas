// Pruebas del chat del sitio web (canal WEB de la bandeja). Sin Meta, sin Mongo real y sin servidor.
// Ejecutar: npm run test:chat-web
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { cleanText, normalizeOrigin, normalizeOrigins, originAllowed, parseVisitorStart } from "../src/lib/webchat/webChatRules";
import { CUSTOMER_SERVICE_WINDOW_MS, validateOutboundAttachment } from "../src/domain/messaging/inboxRules";
import { InMemoryChatDb } from "../src/server/chat-meta/testing/inMemoryMongo";
import { setChatDbForTests } from "../src/server/chat-meta/chatStore";
import { MetaChatService, resetInboxIndexesForTests, webExternalId } from "../src/server/chat-meta/MetaChatService";
import { setInboxDirectoryForTests, type InboxDirectory } from "../src/server/chat-meta/inboxDirectory";
import { setTransportForTests, realTransport, type MessagingTransport } from "../src/server/chat-meta/transport";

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

// Cualquier llamada a Meta hace fallar la prueba: el canal WEB nunca debe usarla.
const metaCalls: string[] = [];
const noMeta = new Proxy(realTransport, {
  get(target, prop) {
    if (prop === "kind") return "real";
    if (prop === "then") return undefined;
    return (...args: unknown[]) => {
      metaCalls.push(String(prop));
      void args;
      throw new Error(`No debía llamar a Meta (${String(prop)})`);
    };
  },
}) as MessagingTransport;

let db: InMemoryChatDb;
before(() => {
  setInboxDirectoryForTests(directory);
  setTransportForTests(noMeta);
});
after(() => {
  setInboxDirectoryForTests(null);
  setChatDbForTests("real", null);
  setTransportForTests(null);
});
function fresh() {
  db = new InMemoryChatDb();
  setChatDbForTests("real", db);
  resetInboxIndexesForTests();
  metaCalls.length = 0;
}

// ---------- Reglas puras ----------

test("dominios: se normalizan desde URL y se aceptan subdominios", () => {
  assert.equal(normalizeOrigin("https://www.Clinica.cl/contacto?x=1"), "www.clinica.cl");
  assert.equal(normalizeOrigin("clinica.cl"), "clinica.cl");
  assert.equal(normalizeOrigin("no es un dominio"), null);
  assert.equal(normalizeOrigin("intranet"), null);
  assert.deepEqual(normalizeOrigins(["clinica.cl", "https://clinica.cl/", "", 3, "otra.cl"]), ["clinica.cl", "otra.cl"]);

  assert.equal(originAllowed([], null), true, "sin lista se acepta cualquier sitio");
  assert.equal(originAllowed(["clinica.cl"], "https://www.clinica.cl/agenda"), true);
  assert.equal(originAllowed(["clinica.cl"], "https://clinica.cl"), true);
  assert.equal(originAllowed(["clinica.cl"], "https://falsaclinica.cl"), false, "no basta con terminar igual");
  assert.equal(originAllowed(["clinica.cl"], "https://clinica.cl.evil.com"), false);
  assert.equal(originAllowed(["clinica.cl"], null), false);
});

test("inicio del chat: nombre, un contacto válido y consentimiento obligatorio", () => {
  assert.deepEqual(parseVisitorStart({ name: " Ana ", email: "ANA@correo.cl", consent: true }), {
    ok: true,
    value: { name: "Ana", email: "ana@correo.cl", phone: null },
  });
  assert.equal(parseVisitorStart({ name: "Ana", phone: "+56 9 1234 5678", consent: true }).ok, true);
  assert.equal(parseVisitorStart({ name: "Ana", consent: true }).ok, false, "falta contacto");
  assert.equal(parseVisitorStart({ name: "Ana", email: "ana@", consent: true }).ok, false);
  assert.equal(parseVisitorStart({ name: "Ana", phone: "123", consent: true }).ok, false);
  assert.equal(parseVisitorStart({ name: "Ana", email: "ana@correo.cl", consent: "true" }).ok, false, "el consentimiento debe ser explícito");
  assert.equal(parseVisitorStart(null).ok, false);
});

test("textos: sin caracteres de control y con tope", () => {
  assert.equal(cleanText("hola\u0000\u0007  mundo\n\n\n\nchao", 100), "hola mundo\n\nchao");
  assert.equal(cleanText("x".repeat(50), 10).length, 10);
  assert.equal(cleanText(42, 10), "");
});

test("el chat del sitio no acepta archivos", () => {
  assert.equal(validateOutboundAttachment("WEB", "image/png", 1000, 4_000_000).ok, false);
});

// ---------- Bandeja ----------

test("el mensaje del visitante entra a la bandeja como canal WEB y sin Meta", async () => {
  fresh();
  await MetaChatService.ingestWebMessage({ clinicId: CLINIC, visitorId: "v1", displayName: "Ana Pérez", email: "ana@correo.cl", phone: null, text: "¿Atienden los sábados?" });
  const list = await MetaChatService.listConversations(CLINIC, "u-camila");
  assert.equal(list.items.length, 1);
  const conv = list.items[0];
  assert.equal(conv.channel, "WEB");
  assert.equal(conv.contact.externalUserId, webExternalId("v1"));
  assert.equal(conv.contact.displayName, "Ana Pérez");
  assert.equal(conv.unreadCount, 1);
  assert.equal(list.summary.web, 1);
  assert.deepEqual(metaCalls, []);
});

test("responder por WEB no llama a Meta y funciona pasadas las 24 horas", async () => {
  fresh();
  const old = new Date(Date.now() - CUSTOMER_SERVICE_WINDOW_MS - 60 * 60_000);
  await MetaChatService.ingestInboundMessage({ clinicId: CLINIC, channel: "WEB", externalUserId: webExternalId("v2"), displayName: "Luis", text: "Hola", occurredAt: old });
  const conv = (await MetaChatService.listConversations(CLINIC, "u-camila")).items[0];
  const sent = await MetaChatService.sendMessage({ clinicId: CLINIC, userId: "u-camila", conversationId: conv.id, text: "Sí, de 9 a 13 h." });
  assert.equal(sent.status, "SENT");
  assert.deepEqual(metaCalls, []);
});

test("el visitante ve solo su conversación, sin notas internas y con el primer nombre de quien responde", async () => {
  fresh();
  await MetaChatService.ingestWebMessage({ clinicId: CLINIC, visitorId: "v3", displayName: "Ana", email: "ana@correo.cl", phone: null, text: "Hola" });
  await MetaChatService.ingestWebMessage({ clinicId: CLINIC, visitorId: "v4", displayName: "Otro", email: "otro@correo.cl", phone: null, text: "Mensaje de otra persona" });
  const convA = (await MetaChatService.listConversations(CLINIC, "u-camila")).items.find((c) => c.contact.externalUserId === webExternalId("v3"));
  assert.ok(convA);
  await MetaChatService.addInternalNote(CLINIC, "u-camila", convA.id, "Paciente con deuda, ojo");
  await MetaChatService.sendMessage({ clinicId: CLINIC, userId: "u-camila", conversationId: convA.id, text: "¡Hola Ana! ¿En qué te ayudamos?" });

  const seen = await MetaChatService.webVisitorMessages(CLINIC, "v3", null);
  assert.deepEqual(seen.map((m) => [m.from, m.text]), [
    ["visitor", "Hola"],
    ["clinic", "¡Hola Ana! ¿En qué te ayudamos?"],
  ]);
  assert.equal(seen[1].author, "Camila");
  assert.ok(!JSON.stringify(seen).includes("deuda"), "la nota interna no llega al visitante");
  assert.ok(!JSON.stringify(seen).includes("otra persona"));

  // Solo lo nuevo desde la última consulta.
  const later = await MetaChatService.webVisitorMessages(CLINIC, "v3", new Date(seen[1].at));
  assert.equal(later.length, 0);
  // Otra sede no ve nada aunque conozca el id del visitante.
  assert.deepEqual(await MetaChatService.webVisitorMessages("otra-sede", "v3", null), []);
});

test("WEB no admite plantillas ni archivos desde la bandeja", async () => {
  fresh();
  await MetaChatService.ingestWebMessage({ clinicId: CLINIC, visitorId: "v5", displayName: "Ana", email: null, phone: "+56912345678", text: "Hola" });
  const conv = (await MetaChatService.listConversations(CLINIC, "u-camila")).items[0];
  await assert.rejects(
    MetaChatService.sendTemplate({ clinicId: CLINIC, userId: "u-camila", conversationId: conv.id, name: "x", language: "es", params: [] } as Parameters<typeof MetaChatService.sendTemplate>[0])
  );
  await assert.rejects(
    MetaChatService.sendMedia({ clinicId: CLINIC, userId: "u-camila", conversationId: conv.id, file: { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mimeType: "image/png", filename: "a.png" } })
  );
  assert.deepEqual(metaCalls, []);
});

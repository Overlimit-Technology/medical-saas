// Prueba HTTP del CRM de mensajeria en MODO PROTOTIPO (datos de ejemplo, Meta e IA simulados).
//
// 1) Base local sembrada (npm run seed:test) y servidor en modo prototipo:
//    CRM_DEMO_MODE=1 MAIL_DRY_RUN=1 SESSION_SECRET=<cualquier-texto-largo> DATABASE_URL=<base local> npx next dev -p 3031
// 2) npm run test:crm:api   (BASE_URL por defecto http://localhost:3031)
//
// No toca Meta, Mongo ni la tabla MetaConnection: todo vive en el almacen de ejemplo del servidor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { before } from "node:test";

const BASE = process.env.BASE_URL ?? "http://localhost:3031";
const CENTRO = "seed_cm_clinic_centro";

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
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cookies.join("; ") },
    body: JSON.stringify({ clinicId }),
  });
  assert.equal(sel.status, 200, `select ${clinicId}`);
  cookies = [...cookies, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])];
  return cookies.join("; ");
}

const call = async (cookie, path, init = {}) => {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(isForm ? {} : { "content-type": "application/json" }), cookie, ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : isForm ? init.body : JSON.stringify(init.body),
    redirect: "manual",
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
};

let admin;
let doctor;
let byName;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

before(async () => {
  admin = await login("admin.centro.test@medigest.test", CENTRO);
  doctor = await login("doctor.general.seed@medigest.test", CENTRO);
  // Estado conocido: datos de ejemplo recien sembrados.
  const reset = await call(admin, "/api/chat-meta/demo/reset", { method: "POST" });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  const list = await call(admin, "/api/chat-meta/conversations");
  byName = Object.fromEntries(list.data.items.map((item) => [item.contact.displayName, item]));
});

test("prototipo: 8 conversaciones de ejemplo de Clinica Demo, insignia y contadores de pestanas", async () => {
  const { status, data } = await call(admin, "/api/chat-meta/conversations");
  assert.equal(status, 200);
  assert.equal(data.mode.demo, true);
  assert.equal(data.mode.label, "Modo prototipo");
  assert.equal(data.items.length, 8);
  assert.deepEqual(new Set(data.items.map((i) => i.channel)), new Set(["WHATSAPP", "INSTAGRAM", "MESSENGER"]));
  for (const item of data.items.filter((i) => i.channel === "WHATSAPP")) assert.match(item.contact.phone, /^\+56 9 0000 01\d\d$/);
  assert.equal(data.tabs.all, 8);
  assert.equal(data.tabs.mine + data.tabs.unassigned <= 8, true);
  assert.ok(data.tabs.unassigned >= 2, "Josefa y Catalina sin asignar");
  assert.ok(data.team.some((m) => m.id === data.currentUserId), "quien abre la bandeja esta en el equipo");
});

test("permisos: un doctor sin permiso Chat Meta no ve la bandeja ni la IA", async () => {
  assert.equal((await call(doctor, "/api/chat-meta/conversations")).status, 403);
  assert.equal((await call(doctor, "/api/chat-meta/assistant", { method: "POST", body: { question: "precios" } })).status, 403);
  assert.equal((await fetch(`${BASE}/api/chat-meta/conversations`)).status, 401);
});

test("estado y asignacion dejan mensajes de sistema", async () => {
  const id = byName["Josefa Muñoz"].id;
  const status = await call(admin, `/api/chat-meta/conversations/${id}`, { method: "PATCH", body: { status: "PENDING" } });
  assert.equal(status.status, 200);
  assert.equal(status.data.conversation.status, "PENDING");
  const list = await call(admin, "/api/chat-meta/conversations");
  const me = list.data.currentUserId;
  const assign = await call(admin, `/api/chat-meta/conversations/${id}`, { method: "PATCH", body: { assignedToUserId: me } });
  assert.equal(assign.data.conversation.assignedToUserId, me);
  const bad = await call(admin, `/api/chat-meta/conversations/${id}`, { method: "PATCH", body: { assignedToUserId: "usuario-que-no-existe" } });
  assert.equal(bad.status, 400);
  const messages = await call(admin, `/api/chat-meta/conversations/${id}`);
  const system = messages.data.items.filter((m) => m.direction === "SYSTEM").map((m) => m.text);
  assert.ok(system.some((t) => t.includes("como Pendiente")));
  assert.ok(system.some((t) => t.includes("tomó la conversación")));
});

test("envio simulado: enviado -> entregado -> leido; idempotente por clientMessageId", async () => {
  const id = byName["Martín Herrera"].id;
  const body = { conversationId: id, text: "Hola Martín, te confirmo la hora del miércoles.", clientMessageId: "prueba-envio-0001" };
  const first = await call(admin, "/api/chat-meta/messages", { method: "POST", body });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.item.status, "SENT");
  const again = await call(admin, "/api/chat-meta/messages", { method: "POST", body });
  assert.equal(again.data.item.id, first.data.item.id, "doble clic no duplica");
  await new Promise((resolve) => setTimeout(resolve, 6_500));
  const after = await call(admin, `/api/chat-meta/conversations/${id}`);
  assert.equal(after.data.items.find((m) => m.id === first.data.item.id).status, "READ");
});

test("ventana de 24 h: texto libre bloqueado al vencer; plantilla aprobada si se puede", async () => {
  const id = byName["Hernán Castro"].id;
  const text = await call(admin, "/api/chat-meta/messages", { method: "POST", body: { conversationId: id, text: "hola" } });
  assert.equal(text.status, 409);
  assert.equal(text.data.code, "WINDOW_CLOSED");
  const templates = await call(admin, "/api/chat-meta/templates");
  assert.equal(templates.status, 200);
  assert.ok(templates.data.items.some((t) => t.name === "presupuesto_listo" && t.status === "APPROVED"));
  const pending = await call(admin, "/api/chat-meta/templates/send", {
    method: "POST",
    body: { conversationId: id, templateName: "resultados_disponibles", language: "es", params: ["Hernán", "laboratorio"] },
  });
  assert.equal(pending.status, 409, "plantilla en revision no se envia");
  const sent = await call(admin, "/api/chat-meta/templates/send", {
    method: "POST",
    body: { conversationId: id, templateName: "presupuesto_listo", language: "es", params: ["Hernán", "10 sesiones de kinesiología"], clientMessageId: "prueba-plantilla-01" },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.equal(sent.data.item.templateName, "presupuesto_listo");
  assert.match(sent.data.item.text, /10 sesiones de kinesiología/);
});

test("prototipo: simular respuesta del contacto reabre la ventana y una conversacion resuelta", async () => {
  const id = byName["Diego Morales"].id;
  assert.equal(byName["Diego Morales"].status, "RESOLVED");
  const sim = await call(admin, `/api/chat-meta/conversations/${id}/simulate`, { method: "POST", body: { text: "Hola, una consulta más" } });
  assert.equal(sim.status, 201);
  const after = await call(admin, `/api/chat-meta/conversations/${id}`);
  assert.equal(after.data.conversation.status, "OPEN");
  assert.ok(after.data.items.some((m) => m.direction === "SYSTEM" && m.text.includes("se reabrió")));
});

test("adjuntos: foto por WhatsApp aceptada; PDF por Instagram rechazado; contenido falso rechazado", async () => {
  const wa = byName["Antonia Reyes"].id;
  const form = new FormData();
  form.set("conversationId", wa);
  form.set("file", new File([PNG], "foto.png", { type: "image/png" }));
  form.set("caption", "Indicaciones de la crema");
  const ok = await call(admin, "/api/chat-meta/messages/media", { method: "POST", body: form });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.item.attachments[0].type, "image");
  const media = await fetch(`${BASE}/api/chat-meta/media?messageId=${ok.data.item.id}&index=0`, { headers: { cookie: admin } });
  assert.equal(media.status, 200);
  assert.equal(media.headers.get("content-type"), "image/png");

  const ig = byName["Catalina Vera"].id;
  const pdf = new FormData();
  pdf.set("conversationId", ig);
  pdf.set("file", new File([Buffer.from("%PDF-1.4 prueba")], "lista.pdf", { type: "application/pdf" }));
  const rejected = await call(admin, "/api/chat-meta/messages/media", { method: "POST", body: pdf });
  assert.equal(rejected.status, 415);

  const fake = new FormData();
  fake.set("conversationId", wa);
  fake.set("file", new File([Buffer.from("<html>no soy una foto</html>")], "foto.jpg", { type: "image/jpeg" }));
  assert.equal((await call(admin, "/api/chat-meta/messages/media", { method: "POST", body: fake })).status, 415);
});

test("IA simulada: precios, esperando respuesta, reclamos y resumen con citas a conversaciones", async () => {
  const ask = (question) => call(admin, "/api/chat-meta/assistant", { method: "POST", body: { question } });
  const prices = await ask("¿Quién preguntó por precios esta semana?");
  assert.equal(prices.status, 200, JSON.stringify(prices.data));
  assert.equal(prices.data.answer.simulated, true);
  const priceNames = prices.data.answer.citations.map((c) => c.contactName);
  assert.ok(priceNames.includes("Josefa Muñoz") && priceNames.includes("Catalina Vera"), priceNames.join(","));

  const complaints = await ask("¿Qué reclamos hay abiertos?");
  assert.deepEqual(complaints.data.answer.citations.map((c) => c.contactName), ["Rodrigo Valdés"]);

  const summary = await ask("Resume la conversación con Martín");
  assert.match(summary.data.answer.answer, /Martín Herrera/);
  assert.equal(summary.data.answer.citations[0].conversationId, byName["Martín Herrera"].id);

  const waiting = await ask("¿Qué pacientes están esperando respuesta?");
  assert.ok(waiting.data.answer.citations.length >= 2);
});

test("ficha: vincular paciente ficticio y agendar cita deja aviso en la conversacion", async () => {
  const id = byName["Catalina Vera"].id;
  const before = await call(admin, `/api/chat-meta/conversations/${id}/contact`);
  assert.equal(before.data.card.linked, false);
  const hits = await call(admin, "/api/chat-meta/patients?q=Catalina");
  assert.equal(hits.data.items[0].id, "demo_pac_catalina");
  assert.equal((await call(admin, `/api/chat-meta/conversations/${id}/contact`, { method: "PUT", body: { patientId: "demo_pac_catalina" } })).status, 200);
  const options = await call(admin, "/api/chat-meta/booking-options");
  const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const booked = await call(admin, `/api/chat-meta/conversations/${id}/appointment`, {
    method: "POST",
    body: { professionalId: options.data.professionals[1].id, date, time: "11:30", durationMin: 30 },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.data));
  const card = await call(admin, `/api/chat-meta/conversations/${id}/contact`);
  assert.equal(card.data.card.linked, true);
  assert.equal(card.data.card.appointments[0].status, "Por confirmar");
  const messages = await call(admin, `/api/chat-meta/conversations/${id}`);
  assert.ok(messages.data.items.some((m) => m.direction === "SYSTEM" && m.text.startsWith("Cita agendada")));
});

test("canales simulados: estados de ejemplo y envio bloqueado si el canal no esta conectado", async () => {
  const state = await call(admin, "/api/meta/connection");
  assert.equal(state.status, 200);
  assert.equal(state.data.mode.demo, true);
  assert.deepEqual(state.data.connections.map((c) => c.status).sort(), ["CONNECTED", "CONNECTED", "CONNECTED"]);
  assert.equal((await call(admin, "/api/meta/demo", { method: "POST", body: { channel: "MESSENGER", state: "ERROR" } })).status, 200);
  const fb = byName["Diego Morales"].id;
  const blocked = await call(admin, "/api/chat-meta/messages", { method: "POST", body: { conversationId: fb, text: "hola" } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, "NOT_CONNECTED");
  // Las rutas que tocan conexiones reales quedan bloqueadas en modo prototipo.
  const real = await call(admin, "/api/meta/disconnect", { method: "POST", body: {} });
  assert.equal(real.status, 409);
  assert.equal(real.data.code, "DEMO_MODE");
  await call(admin, "/api/meta/demo", { method: "POST", body: { channel: "MESSENGER", state: "CONNECTED" } });
});

test("plantillas: crear valida el nombre y nace en revision", async () => {
  const bad = await call(admin, "/api/chat-meta/templates", { method: "POST", body: { name: "Mala Plantilla", category: "UTILITY", language: "es", body: "Hola", examples: [] } });
  assert.equal(bad.status, 400);
  const name = `control_${Date.now().toString(36)}`;
  const ok = await call(admin, "/api/chat-meta/templates", { method: "POST", body: { name, category: "UTILITY", language: "es", body: "Hola {{1}}, te esperamos el {{2}}.", examples: ["Josefa", "lunes"] } });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const list = await call(admin, "/api/chat-meta/templates");
  assert.equal(list.data.items.find((t) => t.name === name).status, "PENDING");
});

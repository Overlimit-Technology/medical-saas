// Sesión 7: API de Tareas (permisos, aislamiento entre sedes y marcado automático).
// Necesita el servidor arriba (BASE_URL, por defecto http://localhost:3000) y `npm run seed:test`.
// Ejecutar: npm run test:tareas
import assert from "node:assert/strict";
import { after, test } from "node:test";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Test1234!";
const SECRETARIA = "secretaria.centro.seed@medigest.test";
const DOCTOR = "doctor.general.seed@medigest.test";
const ADMIN = "admin.sede.test@medigest.test"; // Centro y Norte
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sessions = new Map();
async function login(email, clinicName = "MediGest Centro") {
  const key = `${email}|${clinicName}`;
  if (sessions.has(key)) return sessions.get(key);
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  assert.equal(res.status, 200, `login ${email}`);
  let cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const my = await (await fetch(`${BASE}/api/clinics/my`, { headers: { cookie } })).json();
  const clinic = my.items.find((c) => c.name === clinicName);
  assert.ok(clinic, `${email} no tiene la sede ${clinicName}`);
  const sel = await fetch(`${BASE}/api/clinics/select`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ clinicId: clinic.id }) });
  cookie = [cookie, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  sessions.set(key, cookie);
  return cookie;
}
const api = async (who, path, init = {}) => {
  const [email, clinic] = Array.isArray(who) ? who : [who];
  const cookie = await login(email, clinic);
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.json ? { "content-type": "application/json" } : {}), cookie },
    body: init.json ? JSON.stringify(init.json) : init.body,
  });
};
const tasksOf = async (who, refresh = false) => (await (await api(who, `/api/tareas${refresh ? "?actualizar=1" : ""}`)).json()).data.tasks;

const cleanup = [];
after(async () => {
  for (const id of cleanup) await api(ADMIN, `/api/tareas/${id}`, { method: "DELETE" }).catch(() => undefined);
});

test("crear con lenguaje natural, completar y deshacer", async () => {
  const res = await api(SECRETARIA, "/api/tareas", { method: "POST", json: { text: "Llamar al laboratorio mañana a las 10" } });
  assert.equal(res.status, 201);
  const { item } = await res.json();
  cleanup.push(item.id);
  assert.equal(item.title, "Llamar al laboratorio");
  assert.equal(item.type, "CALL");
  assert.equal(item.dueHasTime, true);
  assert.equal(item.mine, true);
  const done = await (await api(SECRETARIA, `/api/tareas/${item.id}`, { method: "PATCH", json: { status: "DONE" } })).json();
  assert.equal(done.item.status, "DONE");
  const undo = await (await api(SECRETARIA, `/api/tareas/${item.id}`, { method: "PATCH", json: { status: "OPEN" } })).json();
  assert.equal(undo.item.status, "OPEN");
});

test("aislamiento entre sedes: desde Norte no se ve ni se toca una tarea de Centro", async () => {
  const { item } = await (await api(ADMIN, "/api/tareas", { method: "POST", json: { title: "Revisar inventario de Centro" } })).json();
  cleanup.push(item.id);
  const norte = [ADMIN, "MediGest Norte"];
  assert.equal((await tasksOf(norte)).some((t) => t.id === item.id), false);
  assert.equal((await api(norte, `/api/tareas/${item.id}`, { method: "PATCH", json: { status: "DONE" } })).status, 404);
  assert.equal((await api(norte, `/api/tareas/${item.id}`, { method: "DELETE" })).status, 404);
});

test("permisos: el Profesional no recibe tareas de recepción ni de caja", async () => {
  const mine = await tasksOf(DOCTOR);
  const forbidden = mine.filter((t) => ["CITA_MANANA", "RESERVA_ONLINE", "PAGO_VENCIDO", "LEAD_CALIENTE", "VACACIONES", "LIQUIDACION_LISTA"].includes(t.ruleKey));
  assert.deepEqual(forbidden.map((t) => t.title), []);
});

test("permisos: las reglas solo las cambia el Administrador", async () => {
  assert.equal((await api(SECRETARIA, "/api/tareas/reglas")).status, 403);
  assert.equal((await api(DOCTOR, "/api/tareas/reglas", { method: "PUT", json: { ruleKey: "PAGO_VENCIDO", enabled: false } })).status, 403);
  const res = await api(ADMIN, "/api/tareas/reglas");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).items.length, 8);
});

test("las tareas automáticas no se borran (se cierran solas)", async () => {
  const auto = (await tasksOf(SECRETARIA)).find((t) => t.origin === "AUTOMATIC");
  if (!auto) return; // sin datos pendientes en el seed
  const res = await api(SECRETARIA, `/api/tareas/${auto.id}`, { method: "DELETE" });
  assert.equal(res.status, 400);
});

test("confirmar una cita de mañana marca sola su ítem en la tarea por lote", async () => {
  await sleep(3100);
  const batch = (await tasksOf(SECRETARIA, true)).find((t) => t.ruleKey === "CITA_MANANA" && t.status === "OPEN");
  if (!batch) return; // el seed no tiene citas por confirmar mañana
  const items = (await (await api(SECRETARIA, `/api/tareas/${batch.id}/lote`)).json()).data.items;
  const pending = items.find((i) => i.status === "PENDING" && i.appointmentId);
  assert.ok(pending, "debe haber una cita por confirmar");
  assert.equal((await api(SECRETARIA, `/api/appointments/${pending.appointmentId}`, { method: "PATCH", json: { status: "CONFIRMED" } })).status, 200);
  try {
    await sleep(3100);
    await tasksOf(SECRETARIA, true);
    const after1 = (await (await api(SECRETARIA, `/api/tareas/${batch.id}/lote`)).json()).data.items.find((i) => i.id === pending.id);
    assert.equal(after1.status, "DONE");
  } finally {
    await api(SECRETARIA, `/api/appointments/${pending.appointmentId}`, { method: "PATCH", json: { status: "SCHEDULED" } });
    await sleep(3100);
    await tasksOf(SECRETARIA, true);
  }
  const back = (await (await api(SECRETARIA, `/api/tareas/${batch.id}/lote`)).json()).data.items.find((i) => i.id === pending.id);
  assert.equal(back.status, "PENDING", "si vuelve a quedar por confirmar, el ítem vuelve a pendiente");
});

test("una tarea vinculada a un interesado exige el permiso de Interesados", async () => {
  const leadId = "seed_cm_lead_ctro_01"; // interesado del seed en Centro
  assert.equal((await api(DOCTOR, "/api/tareas", { method: "POST", json: { title: "Responder", leadId } })).status, 403);
  const ok = await api(SECRETARIA, "/api/tareas", { method: "POST", json: { title: "Responder hoy", leadId } });
  assert.equal(ok.status, 201);
  const { item } = await ok.json();
  cleanup.push(item.id);
  assert.equal(item.lead.id, leadId);
  assert.equal((await tasksOf(DOCTOR)).some((t) => t.id === item.id), false, "el Profesional sin Interesados no la ve");
});

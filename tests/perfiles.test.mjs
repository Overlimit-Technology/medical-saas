// Sesión 8: perfiles personalizados contra el servidor (BASE_URL, por defecto http://localhost:3000)
// con `npm run seed:test`. Un Contador no ve ninguna ficha clínica ni por URL ni por API, y los
// perfiles respetan la sede. Ejecutar: npm run test:perfiles
import assert from "node:assert/strict";
import { after, test } from "node:test";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Test1234!";
const ADMIN = "admin.sede.test@medigest.test"; // Centro y Norte
const CONTADOR = "contador.centro.test@medigest.test"; // permisos de Contador, solo Centro
const SECRETARIA = "secretaria.centro.seed@medigest.test";
const CONTADOR_ID = "seed_env_contador";
const PACIENTE = "seed_cm_pat_ctro_18";
const CITA = "seed_cm_appt_ctro_general_12_2";

const sessions = new Map();
async function login(email, clinicName = "MediGest Centro") {
  const key = `${email}|${clinicName}`;
  if (sessions.has(key)) return sessions.get(key);
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  assert.equal(res.status, 200, `login ${email}`);
  let cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const my = await (await fetch(`${BASE}/api/clinics/my`, { headers: { cookie } })).json();
  const clinic = my.items.find((c) => c.name === clinicName);
  assert.ok(clinic, `${email} no tiene ${clinicName}`);
  const sel = await fetch(`${BASE}/api/clinics/select`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ clinicId: clinic.id }) });
  cookie = [cookie, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  sessions.set(key, cookie);
  return cookie;
}
const api = async (who, path, init = {}) => {
  const [email, clinic] = Array.isArray(who) ? who : [who];
  return fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.json ? { "content-type": "application/json" } : {}), cookie: await login(email, clinic) },
    body: init.json ? JSON.stringify(init.json) : undefined,
    redirect: "manual",
  });
};
const landing = async (email, path) => new URL((await fetch(`${BASE}${path}`, { headers: { cookie: await login(email) }, redirect: "follow" })).url).pathname;

const created = [];
after(async () => {
  await api(ADMIN, "/api/perfiles/asignar", { method: "POST", json: { userId: CONTADOR_ID, profileId: null } }).catch(() => undefined);
  for (const id of created) await api(ADMIN, `/api/perfiles/${id}`, { method: "DELETE" }).catch(() => undefined);
});

const contadorPerfil = {
  name: `Contador prueba ${Date.now()}`,
  baseRole: "SECRETARY",
  // Se intenta colar la ficha clínica: la API debe quitarla (mínimo legal).
  permissions: ["CAJA", "REPORTES", "LIQUIDACIONES", "TAREAS", "CHAT", "CLINICAL_VISITS"],
  homeVariant: "finanzas",
  template: "CONTADOR",
};

test("el Administrador crea el perfil Contador y la API le quita la ficha clínica", async () => {
  const res = await api(ADMIN, "/api/perfiles", { method: "POST", json: contadorPerfil });
  assert.equal(res.status, 201);
  const { item } = await res.json();
  created.push(item.id);
  assert.equal(item.permissions.includes("CLINICAL_VISITS"), false);
  const assign = await api(ADMIN, "/api/perfiles/asignar", { method: "POST", json: { userId: CONTADOR_ID, profileId: item.id } });
  assert.equal(assign.status, 200);
  const me = await (await api(CONTADOR, "/api/profile/me")).json();
  assert.equal(me.item.accessProfile?.id, item.id);
  assert.deepEqual([...me.item.permissions].sort(), ["CAJA", "CHAT", "LIQUIDACIONES", "REPORTES", "TAREAS"]);
});

test("un Contador no ve ninguna ficha clínica por API", async () => {
  for (const path of [
    `/api/clinical-records?patientId=${PACIENTE}`,
    `/api/consultations/${CITA}`,
    `/api/clinical-visits?patientId=${PACIENTE}`,
    `/api/patients/${PACIENTE}/imaging`,
    `/api/patients/${PACIENTE}`,
    `/api/patients/${PACIENTE}/treatments`,
    "/api/atenciones",
  ]) {
    const res = await api(CONTADOR, path);
    assert.equal(res.status, 403, `${path} debería responder 403 y respondió ${res.status}`);
  }
});

test("un Contador no entra por URL a fichas, pacientes, atenciones ni agenda", async () => {
  for (const path of [`/pacientes/${PACIENTE}`, "/pacientes", `/atenciones/${CITA}`, "/atenciones", "/dictado", "/agenda", `/appointments/${CITA}`]) {
    assert.equal(await landing(CONTADOR, path), "/sin-acceso", path);
  }
});

test("un Contador sí entra a caja, reportes, liquidaciones y tareas", async () => {
  for (const path of ["/caja", "/reportes", "/liquidaciones", "/tareas"]) {
    assert.equal(await landing(CONTADOR, path), path, path);
  }
  assert.equal((await api(CONTADOR, "/api/caja/dia")).status, 200);
  assert.equal((await api(CONTADOR, "/api/reportes")).status, 200);
  assert.equal((await api(CONTADOR, "/api/professional-payouts?month=2026-11")).status, 200);
});

test("los perfiles respetan la sede: desde Norte no se ve ni se toca un perfil de Centro", async () => {
  const centro = await (await api(ADMIN, "/api/perfiles")).json();
  const mine = centro.data.profiles.find((p) => created.includes(p.id));
  assert.ok(mine);
  const norte = [ADMIN, "MediGest Norte"];
  const list = await (await api(norte, "/api/perfiles")).json();
  assert.equal(list.data.profiles.some((p) => p.id === mine.id), false);
  assert.equal((await api(norte, `/api/perfiles/${mine.id}`, { method: "PATCH", json: { ...contadorPerfil, name: "Hackeado" } })).status, 404);
  assert.equal((await api(norte, `/api/perfiles/${mine.id}`, { method: "DELETE" })).status, 404);
  // Desde Norte no se puede asignar un perfil de Centro, ni a alguien que no es del equipo de Norte.
  assert.equal((await api(norte, "/api/perfiles/asignar", { method: "POST", json: { userId: CONTADOR_ID, profileId: mine.id } })).status, 400);
});

test("solo el Administrador maneja perfiles", async () => {
  assert.equal((await api(SECRETARIA, "/api/perfiles")).status, 403);
  assert.equal((await api(CONTADOR, "/api/perfiles", { method: "POST", json: contadorPerfil })).status, 403);
  assert.equal(await landing(SECRETARIA, "/equipo/perfiles"), "/sin-acceso");
});

test("editar el perfil cambia al tiro los permisos de quien lo tiene", async () => {
  const id = created[0];
  const res = await api(ADMIN, `/api/perfiles/${id}`, { method: "PATCH", json: { ...contadorPerfil, permissions: ["CAJA", "TAREAS", "CHAT"] } });
  assert.equal(res.status, 200);
  assert.equal((await api(CONTADOR, "/api/reportes")).status, 403, "sin REPORTES ya no ve reportes, sin volver a entrar");
  await api(ADMIN, `/api/perfiles/${id}`, { method: "PATCH", json: contadorPerfil });
  assert.equal((await api(CONTADOR, "/api/reportes")).status, 200);
});

test("QA sesión 10: el Contador abre el cobro de una cita desde Caja, sin datos clínicos ni de otra sede", async () => {
  const res = await api(CONTADOR, `/api/caja/citas/${CITA}`);
  assert.equal(res.status, 200);
  const { item } = await res.json();
  assert.deepEqual(Object.keys(item).sort(), ["box", "doctor", "doctorId", "id", "patient", "paymentEntry", "paymentStatus", "startAt", "status", "treatmentPlan"]);
  assert.deepEqual(Object.keys(item.patient).sort(), ["firstName", "id", "lastName"]);
  // Sigue sin poder abrir la cita completa (agenda) ni sus fichas.
  assert.equal((await api(CONTADOR, `/api/appointments/${CITA}`)).status, 403);
  // Datos inválidos: no cobra nada.
  assert.equal((await api(CONTADOR, `/api/caja/citas/${CITA}`, { method: "POST", json: { paymentStatus: "PAID" } })).status, 410, "1.4: el cobro antiguo quedó cerrado");
  // Otra sede no ve la cita.
  assert.equal((await api([ADMIN, "MediGest Norte"], `/api/caja/citas/${CITA}`)).status, 404);
});

test("QA sesión 10: en Equipo, el RUN y el teléfono del personal solo los ve el Administrador", async () => {
  const sec = await (await api(SECRETARIA, "/api/users")).json();
  assert.ok(sec.items.length > 0);
  assert.ok(sec.items.every((u) => (u.profile?.rut ?? null) === null && (u.profile?.phone ?? null) === null && (u.doctorProfile?.rut ?? null) === null));
  const adm = await (await api(ADMIN, "/api/users")).json();
  assert.ok(adm.items.some((u) => u.profile?.rut || u.doctorProfile?.rut), "el Administrador sí ve el RUN");
});

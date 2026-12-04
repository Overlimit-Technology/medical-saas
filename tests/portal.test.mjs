// Sesión 9: portal del paciente con enlace personal, contra el servidor (BASE_URL, por defecto
// http://localhost:3000) con los seeds de prueba. Solo datos administrativos (nada clínico),
// el enlace se puede revocar y solo quien tiene PATIENTS lo crea. Ejecutar: npm run test:portal
import assert from "node:assert/strict";
import { after, test } from "node:test";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Test1234!";
const SECRETARIA = "secretaria.centro.seed@medigest.test";
const ADMIN = "admin.sede.test@medigest.test"; // Centro y Norte
const CONTADOR = "contador.centro.test@medigest.test"; // sin PATIENTS
const PACIENTE = "seed_cm_pat_ctro_18";
const OTRA_CITA = "seed_cm_appt_ctro_general_12_2";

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
const staff = async (who, path, method = "GET") => {
  const [email, clinic] = Array.isArray(who) ? who : [who];
  return fetch(`${BASE}${path}`, { method, headers: { cookie: await login(email, clinic) }, redirect: "manual" });
};
const portal = (token, path = "", init = {}) =>
  fetch(`${BASE}/api/enlace/${encodeURIComponent(token)}${path}`, {
    method: init.method ?? "GET",
    headers: init.json ? { "content-type": "application/json" } : {},
    body: init.json ? JSON.stringify(init.json) : undefined,
  });

let token = null;
after(async () => {
  await staff(SECRETARIA, `/api/pacientes/${PACIENTE}/portal`, "DELETE").catch(() => undefined);
});

test("la secretaria crea el enlace y el paciente ve sus horas sin datos clínicos", async () => {
  const res = await staff(SECRETARIA, `/api/pacientes/${PACIENTE}/portal`, "POST");
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.match(data.url, /\/enlace\/[A-Za-z0-9_-]{30,}$/);
  token = data.url.split("/enlace/")[1];

  const st = await (await staff(SECRETARIA, `/api/pacientes/${PACIENTE}/portal`)).json();
  assert.equal(st.data.active, true);

  const view = await portal(token);
  assert.equal(view.status, 200);
  const body = await view.json();
  assert.ok(body.data.patient.firstName);
  assert.ok(Array.isArray(body.data.upcoming));
  const text = JSON.stringify(body);
  for (const forbidden of ["diagnos", "clinicalRecord", "observation", "\"run\"", "anamnesis", "notes"]) {
    assert.ok(!text.toLowerCase().includes(forbidden.toLowerCase()), `el portal no debe mostrar ${forbidden}`);
  }
});

test("un enlace inventado no abre nada", async () => {
  assert.equal((await portal("enlace-falso-que-no-existe-1234567890")).status, 404);
  assert.equal((await portal("corto")).status, 404);
});

test("el paciente no puede tocar citas de otra persona ni mandar acciones raras", async () => {
  const body = await (await portal(token)).json();
  const own = new Set([...body.data.upcoming, ...body.data.past].map((a) => a.id));
  if (!own.has(OTRA_CITA)) {
    const res = await portal(token, `/citas/${OTRA_CITA}`, { method: "POST", json: { action: "cancelar" } });
    // PA15: «no encontramos esa cita» responde 404 (antes 400).
    assert.ok([400, 404].includes(res.status), `status ${res.status}`);
  }
  const bad = await portal(token, `/citas/${OTRA_CITA}`, { method: "POST", json: { action: "borrar" } });
  assert.equal(bad.status, 400);
});

test("sin el permiso Pacientes no se crean enlaces, y otra sede no ve al paciente", async () => {
  assert.equal((await staff(CONTADOR, `/api/pacientes/${PACIENTE}/portal`, "POST")).status, 403);
  const norte = await staff([ADMIN, "MediGest Norte"], `/api/pacientes/${PACIENTE}/portal`, "POST");
  assert.equal(norte.status, 404);
});

test("al revocar el enlace deja de funcionar al tiro", async () => {
  const res = await staff(SECRETARIA, `/api/pacientes/${PACIENTE}/portal`, "DELETE");
  assert.equal(res.status, 200);
  assert.equal((await portal(token)).status, 404);
});

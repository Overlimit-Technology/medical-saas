// Seguridad y acceso por rol (rediseño, sesión 4). Corre contra un servidor ya levantado
// (BASE_URL, por defecto http://localhost:3000) con la base sembrada (npm run seed:test).
// Ejecutar: npm run test:security
//
// Cada prueba corresponde a un hallazgo de docs/rediseno/auditoria-ux.md (sección 5) y se
// escribió antes de corregirlo: falla con el código de la sesión 3 y pasa después.
import assert from "node:assert/strict";
import test from "node:test";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Test1234!"; // cuentas de prueba (docs/CUENTAS-DE-PRUEBA.md)
const SECRETARIA = "secretaria.centro.seed@medigest.test"; // tiene permiso USERS, no es administradora
const DOCTOR = "doctor.general.seed@medigest.test"; // sin PATIENTS ni USERS
const ADMIN = "admin.sede.test@medigest.test"; // administradora de Centro y Norte

const sessions = new Map();
async function login(email) {
  if (sessions.has(email)) return sessions.get(email);
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `login ${email}`);
  let cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const my = await (await fetch(`${BASE}/api/clinics/my`, { headers: { cookie } })).json();
  const centro = my.items.find((c) => c.name === "MediGest Centro") ?? my.items[0];
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ clinicId: centro.id }),
  });
  const clinicCookie = sel.headers.getSetCookie().map((c) => c.split(";")[0]);
  cookie = [cookie, ...clinicCookie].join("; ");
  sessions.set(email, cookie);
  return cookie;
}

const api = async (email, path, init = {}) =>
  fetch(`${BASE}${path}`, { ...init, headers: { ...(init.headers ?? {}), cookie: email ? await login(email) : "" }, redirect: "manual" });

/** Sigue redirecciones y devuelve la ruta final (para pantallas). */
async function landing(email, path) {
  const res = await fetch(`${BASE}${path}`, { headers: { cookie: await login(email) }, redirect: "follow" });
  return new URL(res.url).pathname;
}

test("A-N6: una API sin sesión responde 401 (no 400)", async () => {
  const res = await api(null, "/api/patients");
  assert.equal(res.status, 401);
});

test("A-N6: una API sin permiso responde 403 (no 400)", async () => {
  const res = await api(DOCTOR, "/api/users");
  assert.equal(res.status, 403);
});

test("A-N2: el Profesional no puede leer el seguimiento (tratamientos y pagos) de toda la sede", async () => {
  const res = await api(DOCTOR, "/api/seguimiento");
  assert.equal(res.status, 403);
});

test("A-N1: el panel de la sede (api/clinic-dashboard) es solo para el Administrador", async () => {
  assert.equal((await api(SECRETARIA, "/api/clinic-dashboard")).status, 403);
  assert.equal((await api(DOCTOR, "/api/clinic-dashboard")).status, 403);
  assert.equal((await api(ADMIN, "/api/clinic-dashboard")).status, 200);
});

for (const [email, path, label] of [
  [SECRETARIA, "/asistente-ia", "dictado por voz"],
  [SECRETARIA, "/mis-boletas", "boletas del profesional"],
  [DOCTOR, "/clinic-dashboard", "panel de la sede"],
  [DOCTOR, "/vacaciones", "vacaciones del equipo"],
  [SECRETARIA, "/legacy-access", "pantalla del software antiguo"],
]) {
  test(`A-N1: ${email.split("@")[0]} no entra por URL a ${label} (${path})`, async () => {
    const final = await landing(email, path);
    assert.ok(final === "/sin-acceso" || final === "/inicio", `terminó en ${final}`);
  });
}

test("A-N1: el Profesional sí entra a su dictado y a sus boletas", async () => {
  assert.equal(await landing(DOCTOR, "/asistente-ia"), "/dictado");
  assert.equal(await landing(DOCTOR, "/mis-boletas"), "/mis-boletas");
});

test("A-N3: los datos de una cita no exponen permisos, último ingreso ni firma del profesional", async () => {
  const res = await api(SECRETARIA, "/api/patients/seed_cm_pat_ctro_01");
  assert.equal(res.status, 200);
  const text = await res.text();
  for (const field of ['"permissions"', '"lastLoginAt"', '"isSuperAdmin"', '"signatureUrl"', '"mustChangePassword"']) {
    assert.ok(!text.includes(field), `la respuesta incluye ${field}`);
  }
});

test("A-N3: la lista de profesionales no expone permisos ni último ingreso", async () => {
  const res = await api(SECRETARIA, "/api/doctors");
  const text = await res.text();
  for (const field of ['"permissions"', '"lastLoginAt"', '"isSuperAdmin"', '"mustChangePassword"']) {
    assert.ok(!text.includes(field), `la respuesta incluye ${field}`);
  }
});

test("A-N4: quien tiene USERS pero no es Administrador no puede eliminar personas", async () => {
  // Id inexistente: si la regla falla, la API respondería "no encontrado" (400/404) en vez de 403. No borra nada.
  const res = await api(SECRETARIA, "/api/users/usuario-que-no-existe", { method: "DELETE" });
  assert.equal(res.status, 403);
});

test("C-01: los tratamientos y precios son de cada sede (cambiar uno en Centro no cambia Norte)", async () => {
  const cookieCentro = await login(ADMIN);
  const centro = await (await fetch(`${BASE}/api/treatments`, { headers: { cookie: cookieCentro } })).json();
  assert.ok(centro.ok && centro.items.length > 0, "Centro tiene tratamientos");

  const my = await (await fetch(`${BASE}/api/clinics/my`, { headers: { cookie: cookieCentro } })).json();
  const norte = my.items.find((c) => c.name === "MediGest Norte");
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cookieCentro },
    body: JSON.stringify({ clinicId: norte.id }),
  });
  const base = cookieCentro.split("; ").filter((c) => !c.startsWith("mg_clinic="));
  const cookieNorte = [...base, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  const norteList = await (await fetch(`${BASE}/api/treatments`, { headers: { cookie: cookieNorte } })).json();

  const centroIds = new Set(centro.items.map((t) => t.id));
  const shared = norteList.items.filter((t) => centroIds.has(t.id));
  assert.equal(shared.length, 0, `Centro y Norte comparten ${shared.length} tratamientos (mismo registro)`);
});

// ── Sesión 5: ficha del paciente ──────────────────────────────────────────────
const PACIENTE = "seed_cm_pat_ctro_18"; // Alonso Jorquera, sede Centro (seed:test)

test("Sesión 5: la secretaria ve la lista de estudios de imagen, sin imagen ni observación", async () => {
  const res = await api(SECRETARIA, `/api/patients/${PACIENTE}/imaging`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.restricted, true);
  for (const item of json.items) {
    assert.equal(item.imageUrl, null);
    assert.equal(item.observation, null);
  }
});

test("Sesión 5: la secretaria no puede leer fichas clínicas; el Administrador sí", async () => {
  assert.equal((await api(SECRETARIA, `/api/clinical-records?patientId=${PACIENTE}`)).status, 403);
  assert.equal((await api(ADMIN, `/api/clinical-records?patientId=${PACIENTE}`)).status, 200);
});

test("Sesión 5: buscar con nombre y apellido encuentra al paciente", async () => {
  const res = await api(SECRETARIA, `/api/patients?q=${encodeURIComponent("alonso jorquera")}`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.ok(json.items.some((p) => p.id === PACIENTE), "debe aparecer Alonso Jorquera");
  assert.ok("nextAppointmentAt" in json.items[0] && "lastVisitAt" in json.items[0]);
});

test("Sesión 5: /sala-de-espera redirige a la Agenda", async () => {
  assert.equal(await landing(SECRETARIA, "/sala-de-espera"), "/agenda");
});

// ── Sesión 6: profesional y administrador ─────────────────────────────────────
const CITA_DOCTOR = "seed_cm_appt_ctro_general_12_2"; // cita de hoy del Profesional general (seed:test)

test("Sesión 6: la secretaria no abre la consola de una atención (trae datos clínicos)", async () => {
  assert.equal((await api(SECRETARIA, `/api/consultations/${CITA_DOCTOR}`)).status, 403);
  assert.equal(await landing(SECRETARIA, `/atenciones/${CITA_DOCTOR}`), "/sin-acceso");
});

test("Sesión 6: el Profesional ve su próximo paciente, sus pacientes de hoy y sus fichas sin cerrar", async () => {
  const res = await api(DOCTOR, "/api/atenciones");
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.ok(Array.isArray(data.today) && Array.isArray(data.open) && "next" in data);
  assert.equal((await api(SECRETARIA, "/api/atenciones")).status, 403);
});

test("Sesión 6: los reportes son solo del Administrador", async () => {
  assert.equal((await api(SECRETARIA, "/api/reportes")).status, 403);
  assert.equal((await api(DOCTOR, "/api/reportes")).status, 403);
  const res = await api(ADMIN, "/api/reportes?periodo=semana");
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.periodo, "semana");
  assert.ok("completed" in data.kpis && "completed" in data.prev);
});

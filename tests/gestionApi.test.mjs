// Pruebas de API de la gestion de clientes del super admin, contra un servidor local ya levantado
// (BASE_URL, por defecto http://localhost:3041) y la base LOCAL de .env (se niega a correr contra otra).
// El servidor debe correr con AI_PROVIDER=mock y MAIL_DRY_RUN=1 (no se envia ningun correo real).
// Ejecutar: npm run test:gestion:api
//
// Cada prueba usa nombres con prefijo QA-GESTION- y al final borra lo que creo. La sede de prueba
// seed_cm_clinic_centro se usa para la IA y se deja como estaba.
import "dotenv/config";
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import pg from "pg";

const BASE = process.env.BASE_URL ?? "http://localhost:3041";
const PASSWORD = "Test1234!"; // clave de las cuentas de prueba (docs/CUENTAS-DE-PRUEBA.md)
const SUPER = "admin.seed@medigest.test";
const DOCTOR = "doctor.general.seed@medigest.test"; // sede Centro
const SECRETARIA = "secretaria.centro.seed@medigest.test";
const ADMIN_SEDE = "admin.centro.test@medigest.test"; // puede no existir en la base local
const CENTRO = "seed_cm_clinic_centro";
const RUN = Date.now().toString(36);
const PREFIX = `QA-GESTION-${RUN}`;

const dbUrl = process.env.DATABASE_URL ?? process.env.DIRECT_URL;
const dbHost = dbUrl ? new URL(dbUrl).hostname : "";
if (!["127.0.0.1", "localhost", "::1"].includes(dbHost)) {
  throw new Error(`Estas pruebas solo corren contra una base local (DATABASE_URL apunta a "${dbHost}").`);
}
const db = new pg.Client({ connectionString: dbUrl });

async function login(email, password = PASSWORD) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) return null;
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

async function selectClinic(cookie, clinicId) {
  const res = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ clinicId }),
  });
  const extra = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  return { status: res.status, cookie: [cookie, ...extra].join("; ") };
}

async function call(cookie, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const type = res.headers.get("content-type") ?? "";
  const data = type.includes("json") ? await res.json().catch(() => null) : await res.text();
  return { status: res.status, data, headers: res.headers };
}

const state = { superCookie: null, created: { clinicIds: [], planIds: [], emails: [] }, centroBefore: null };

before(async () => {
  await db.connect();
  state.superCookie = await login(SUPER);
  assert.ok(state.superCookie, "login super admin");
  const { rows } = await db.query(`SELECT "aiTokenQuotaOverride", "aiQuotaRule", "aiPaused" FROM "Clinic" WHERE id = $1`, [CENTRO]);
  state.centroBefore = rows[0] ?? null;
});

after(async () => {
  // Limpieza: solo lo creado por esta corrida (prefijo QA-GESTION-) y la IA de Centro como estaba.
  const ids = state.created.clinicIds;
  if (ids.length) {
    await db.query(`DELETE FROM "SuperAdminAuditLog" WHERE "clinicId" = ANY($1)`, [ids]);
    for (const id of ids) await db.query(`DELETE FROM "AuditLog" WHERE event LIKE 'SUPERADMIN_%' AND detail LIKE $1`, [`%${id}%`]);
    await db.query(`DELETE FROM "AiUsageLog" WHERE "clinicId" = ANY($1)`, [ids]);
    await db.query(`DELETE FROM "User" WHERE id IN (SELECT "userId" FROM "ClinicMembership" WHERE "clinicId" = ANY($1))`, [ids]);
    await db.query(`DELETE FROM "Clinic" WHERE id = ANY($1)`, [ids]);
  }
  await db.query(`DELETE FROM "SuperAdminAuditLog" WHERE action IN ('PLAN_CREATE','PLAN_UPDATE') AND summary LIKE $1`, [`%${PREFIX}%`]);
  await db.query(`DELETE FROM "Plan" WHERE name LIKE $1`, [`${PREFIX}%`]);
  await db.query(`DELETE FROM "AiUsageLog" WHERE model = 'qa-gestion'`);
  if (state.centroBefore) {
    await db.query(`UPDATE "Clinic" SET "aiTokenQuotaOverride" = $2, "aiQuotaRule" = $3, "aiPaused" = $4 WHERE id = $1`, [
      CENTRO,
      state.centroBefore.aiTokenQuotaOverride,
      state.centroBefore.aiQuotaRule,
      state.centroBefore.aiPaused,
    ]);
  }
  await db.end();
});

// ------------------------------------------------------------------------------------------
// Permisos: todas las rutas nuevas
// ------------------------------------------------------------------------------------------

const ROUTES = [
  ["GET", "/api/super-admin/clinics/search"],
  ["GET", `/api/super-admin/clinics/${CENTRO}/charges`],
  ["GET", `/api/super-admin/clinics/${CENTRO}/ai-usage`],
  ["PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { paused: true }],
  ["GET", `/api/super-admin/clinics/${CENTRO}/modules`],
  ["GET", `/api/super-admin/clinics/${CENTRO}/activity`],
  ["POST", `/api/super-admin/clinics/${CENTRO}/users/x/reset-password`, {}],
  ["GET", "/api/super-admin/billing/charges"],
  ["POST", "/api/super-admin/billing/charges/generate", {}],
  ["POST", "/api/super-admin/billing/payments", {}],
  ["POST", "/api/super-admin/billing/charges/x/remind", {}],
  ["POST", "/api/super-admin/billing/charges/x/void", { reason: "prueba" }],
  ["GET", "/api/super-admin/ai-usage"],
  ["GET", "/api/super-admin/ai-usage/settings"],
  ["PATCH", "/api/super-admin/ai-usage/settings", { defaultRule: "PAUSAR" }],
  ["GET", "/api/super-admin/plans"],
  ["POST", "/api/super-admin/plans", { name: "x", monthlyPrice: 1 }],
  ["PATCH", "/api/super-admin/plans/x", { isActive: false }],
  ["GET", "/api/super-admin/gestion/resumen"],
  ["POST", `/api/super-admin/clinics/${CENTRO}/action`, { action: "suspend" }],
];

test("sin sesion: 401 en todas las rutas nuevas", async () => {
  for (const [method, path, body] of ROUTES) {
    assert.equal((await call(null, method, path, body)).status, 401, `${method} ${path}`);
  }
});

test("admin de sede, doctor y secretaria: 403 en todas las rutas nuevas (y no cambia nada)", async () => {
  const accounts = [DOCTOR, SECRETARIA, ADMIN_SEDE];
  let tested = 0;
  for (const email of accounts) {
    const cookie = await login(email);
    if (!cookie) {
      assert.equal(email, ADMIN_SEDE, `${email} deberia poder entrar`);
      continue; // admin.centro.test no esta sembrado en esta base local
    }
    tested += 1;
    for (const [method, path, body] of ROUTES) {
      const res = await call(cookie, method, path, body);
      assert.equal(res.status, 403, `${email} ${method} ${path}`);
      assert.equal(res.data.ok, false);
    }
  }
  assert.ok(tested >= 2);
  const { rows } = await db.query(`SELECT "aiPaused", "isActive" FROM "Clinic" WHERE id = $1`, [CENTRO]);
  assert.equal(rows[0].isActive, true);
  assert.equal(rows[0].aiPaused, state.centroBefore.aiPaused);
});

// ------------------------------------------------------------------------------------------
// Planes
// ------------------------------------------------------------------------------------------

test("planes: crear, nombre repetido 409, validacion y desactivar", async () => {
  const name = `${PREFIX} Plan`;
  const created = await call(state.superCookie, "POST", "/api/super-admin/plans", {
    name,
    monthlyPrice: 45000,
    maxUsers: 5,
    aiMonthlyTokenQuota: 1000,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const plan = created.data.plan;
  state.created.planIds.push(plan.id);
  assert.equal(plan.monthlyPrice, 45000);
  assert.equal(plan.clinics, 0);

  assert.equal((await call(state.superCookie, "POST", "/api/super-admin/plans", { name: name.toUpperCase(), monthlyPrice: 1 })).status, 409);
  const bad = await call(state.superCookie, "POST", "/api/super-admin/plans", { name: "x", monthlyPrice: -1 });
  assert.equal(bad.status, 400);
  assert.equal((await call(state.superCookie, "POST", "/api/super-admin/plans", { name: `${PREFIX} y`, monthlyPrice: 1, extra: 1 })).status, 400);

  const off = await call(state.superCookie, "PATCH", `/api/super-admin/plans/${plan.id}`, { isActive: false });
  assert.equal(off.status, 200);
  assert.equal(off.data.plan.isActive, false);
  const list = await call(state.superCookie, "GET", "/api/super-admin/plans");
  assert.ok(!list.data.plans.some((p) => p.id === plan.id), "los inactivos no salen por defecto");
  const all = await call(state.superCookie, "GET", "/api/super-admin/plans?incluirInactivos=1");
  assert.ok(all.data.plans.some((p) => p.id === plan.id));
  await call(state.superCookie, "PATCH", `/api/super-admin/plans/${plan.id}`, { isActive: true });
  state.planId = plan.id;

  const audit = await db.query(`SELECT action FROM "SuperAdminAuditLog" WHERE action LIKE 'PLAN_%' AND summary LIKE $1`, [`%${name}%`]);
  assert.ok(audit.rows.some((r) => r.action === "PLAN_CREATE"));
  assert.ok(audit.rows.some((r) => r.action === "PLAN_UPDATE"));
});

// ------------------------------------------------------------------------------------------
// Clientes
// ------------------------------------------------------------------------------------------

test("crear cliente con plan: aparece En prueba, auditado y bienvenida SIMULADA", async () => {
  assert.ok(state.planId, "requiere la prueba de planes");
  const email = `qa.gestion.${RUN}@medigest.test`;
  const res = await call(state.superCookie, "POST", "/api/super-admin/clinics", {
    name: `${PREFIX} Clinica`,
    city: "Santiago",
    billingStatus: "TRIAL",
    trialDays: 14,
    planId: state.planId,
    taxId: "76.123.456-7",
    sendWelcomeEmail: true,
    admin: { email, firstName: "QA", lastName: "Gestion" },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.welcomeEmail, "SIMULADO");
  assert.ok(res.data.temporaryPassword);
  state.clinicId = res.data.clinic.id;
  state.adminEmail = email;
  state.adminPassword = res.data.temporaryPassword;
  state.created.clinicIds.push(state.clinicId);

  const search = await call(state.superCookie, "GET", `/api/super-admin/clinics/search?q=${encodeURIComponent(PREFIX)}&estado=prueba`);
  assert.equal(search.status, 200);
  const row = search.data.items.find((c) => c.id === state.clinicId);
  assert.ok(row, "aparece en el listado filtrado");
  assert.equal(row.status, "EN_PRUEBA");
  assert.equal(row.plan.id, state.planId);
  assert.equal(row.monthlyPrice, 45000);
  assert.equal(row.users.active, 1);
  assert.equal(search.data.counts.prueba >= 1, true);

  const byTax = await call(state.superCookie, "GET", `/api/super-admin/clinics/search?q=76.123.456`);
  assert.ok(byTax.data.items.some((c) => c.id === state.clinicId), "busca por RUT");

  const audit = await db.query(`SELECT action FROM "SuperAdminAuditLog" WHERE "clinicId" = $1`, [state.clinicId]);
  assert.ok(audit.rows.some((r) => r.action === "CLINIC_CREATE"));
  const { rows } = await db.query(`SELECT "billingDay" FROM "Clinic" WHERE id = $1`, [state.clinicId]);
  assert.ok(rows[0].billingDay >= 1 && rows[0].billingDay <= 28);

  const csv = await call(state.superCookie, "GET", `/api/super-admin/clinics/search?q=${encodeURIComponent(PREFIX)}&format=csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.ok(csv.data.includes(`${PREFIX} Clinica`));
});

test("ficha: perfil, modulos, actividad, cobros e IA del cliente", async () => {
  const detail = await call(state.superCookie, "GET", `/api/super-admin/clinics/${state.clinicId}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.data.clinic && detail.data.users && detail.data.history, "claves antiguas intactas");
  assert.equal(detail.data.profile.clinic.status, "EN_PRUEBA");
  assert.equal(detail.data.profile.ai.rule, "AVISAR");
  assert.equal(detail.data.profile.ai.blocking, false);
  const modules = await call(state.superCookie, "GET", `/api/super-admin/clinics/${state.clinicId}/modules`);
  assert.ok(modules.data.modules.length > 0);
  const activity = await call(state.superCookie, "GET", `/api/super-admin/clinics/${state.clinicId}/activity`);
  assert.ok(activity.data.items.some((a) => a.action === "CLINIC_CREATE"));
  assert.equal((await call(state.superCookie, "GET", `/api/super-admin/clinics/nope/charges`)).status, 404);
  assert.equal((await call(state.superCookie, "GET", `/api/super-admin/clinics/${state.clinicId}/ai-usage?month=2026-13`)).status, 400);
});

test("extender prueba (y 409 si no esta en prueba); cambiar plan", async () => {
  const ext = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, {
    action: "extend_trial",
    days: 7,
    note: "Pidio mas tiempo",
  });
  assert.equal(ext.status, 200, JSON.stringify(ext.data));
  const other = await call(state.superCookie, "POST", "/api/super-admin/plans", { name: `${PREFIX} Plan B`, monthlyPrice: 70000 });
  state.created.planIds.push(other.data.plan.id);
  const change = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, {
    action: "change_plan",
    planId: other.data.plan.id,
  });
  assert.equal(change.status, 200);
  assert.equal(change.data.clinic.planName, `${PREFIX} Plan B`);
  assert.equal(change.data.clinic.monthlyPrice, 70000);

  // Convertir a suscripcion activa para las pruebas de cobro.
  const convert = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, { action: "end_trial", outcome: "convert" });
  assert.equal(convert.status, 200);
  assert.equal(convert.data.clinic.billingStatus, "ACTIVE");
  const again = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, { action: "extend_trial", days: 3 });
  assert.equal(again.status, 409);
});

test("suspender con motivo bloquea al admin de la sede; reactivar con nota le devuelve el acceso", async () => {
  // El admin nuevo cambia su clave temporal y entra a su sede.
  let cookie = await login(state.adminEmail, state.adminPassword);
  assert.ok(cookie);
  const newPassword = `Qa-${RUN}-Clave1`;
  const changed = await fetch(`${BASE}/api/auth/change-password`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ currentPassword: state.adminPassword, newPassword }),
  });
  assert.equal(changed.status, 200);
  cookie = await login(state.adminEmail, newPassword);
  const sel = await selectClinic(cookie, state.clinicId);
  assert.equal(sel.status, 200);
  cookie = sel.cookie;
  assert.equal((await call(cookie, "GET", "/api/clinic-dashboard")).status, 200, "con acceso antes de suspender");

  const suspend = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, {
    action: "suspend",
    reason: "FALTA_PAGO",
    note: "QA",
    notifyAdmin: true,
  });
  assert.equal(suspend.status, 200, JSON.stringify(suspend.data));
  assert.equal(suspend.data.notice, "SIMULADO");
  assert.equal(suspend.data.clinic.suspensionReason, "FALTA_PAGO");
  const blocked = await call(cookie, "GET", "/api/clinic-dashboard");
  assert.notEqual(blocked.status, 200, "sin acceso con la sede suspendida");

  const reactivate = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, {
    action: "reactivate",
    until: "GRACE_7",
    note: "Prometio pagar",
  });
  assert.equal(reactivate.status, 200);
  assert.ok(reactivate.data.clinic.graceUntil);
  assert.equal(reactivate.data.clinic.suspensionReason, null);
  assert.equal((await call(cookie, "GET", "/api/clinic-dashboard")).status, 200, "vuelve a entrar");

  const audit = await db.query(`SELECT action, note FROM "SuperAdminAuditLog" WHERE "clinicId" = $1 ORDER BY "createdAt"`, [state.clinicId]);
  const actions = audit.rows.map((r) => r.action);
  for (const a of ["CLINIC_EXTEND_TRIAL", "CLINIC_CHANGE_PLAN", "CLINIC_END_TRIAL_CONVERT", "CLINIC_SUSPEND", "CLINIC_REACTIVATE"]) {
    assert.ok(actions.includes(a), a);
  }
  assert.ok(audit.rows.some((r) => r.action === "CLINIC_REACTIVATE" && r.note === "Prometio pagar"));
});

// ------------------------------------------------------------------------------------------
// Cobranza
// ------------------------------------------------------------------------------------------

test("generar cobros es idempotente; un cobro con vencimiento pasado queda OVERDUE y la sede PAST_DUE", async () => {
  const first = await call(state.superCookie, "POST", "/api/super-admin/billing/charges/generate", {});
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const second = await call(state.superCookie, "POST", "/api/super-admin/billing/charges/generate", {});
  assert.equal(second.data.created, 0, "la segunda llamada no crea nada");

  // Cobro de un periodo anterior, pendiente y con vencimiento hace 3 dias.
  const { rows } = await db.query(
    `INSERT INTO "SubscriptionCharge" (id, "clinicId", period, amount, "dueDate", status, "createdAt", "updatedAt")
     VALUES ($1, $2, '2020-01', 70000, NOW() AT TIME ZONE 'UTC' - INTERVAL '3 days', 'PENDING', NOW(), NOW()) RETURNING id`,
    [`qa_${RUN}_old`, state.clinicId]
  );
  state.overdueChargeId = rows[0].id;
  const sync = await call(state.superCookie, "POST", "/api/super-admin/billing/charges/generate", {});
  assert.ok(sync.data.overdueMarked >= 1);
  const charge = await db.query(`SELECT status FROM "SubscriptionCharge" WHERE id = $1`, [state.overdueChargeId]);
  assert.equal(charge.rows[0].status, "OVERDUE");
  const clinic = await db.query(`SELECT "billingStatus" FROM "Clinic" WHERE id = $1`, [state.clinicId]);
  assert.equal(clinic.rows[0].billingStatus, "PAST_DUE");

  const board = await call(state.superCookie, "GET", `/api/super-admin/billing/charges?filtro=vencidos&q=${encodeURIComponent(PREFIX)}`);
  assert.equal(board.status, 200);
  assert.ok(board.data.rows.some((r) => r.id === state.overdueChargeId && r.status === "OVERDUE" && r.daysOverdue >= 3));
  assert.equal(board.data.weekly.length, 6);
  const search = await call(state.superCookie, "GET", `/api/super-admin/clinics/search?q=${encodeURIComponent(PREFIX)}&estado=vencido`);
  assert.ok(search.data.items.some((c) => c.id === state.clinicId && c.status === "PAGO_VENCIDO"));
});

test("recordatorio SIMULADO y segundo en 24 h -> 409", async () => {
  const first = await call(state.superCookie, "POST", `/api/super-admin/billing/charges/${state.overdueChargeId}/remind`, {});
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.email, "SIMULADO");
  assert.equal((await call(state.superCookie, "POST", `/api/super-admin/billing/charges/${state.overdueChargeId}/remind`, {})).status, 409);
});

test("pago manual con reactivar: cobro PAID, sede activa y al dia; pago sobre cobro anulado -> 409", async () => {
  await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/action`, { action: "suspend", reason: "FALTA_PAGO" });
  const pay = await call(state.superCookie, "POST", "/api/super-admin/billing/payments", {
    clinicId: state.clinicId,
    period: "2020-01",
    amount: 70000,
    paidAt: new Date().toISOString().slice(0, 10),
    method: "TRANSFER",
    reference: "QA-123",
    reactivate: true,
    sendReceipt: true,
  });
  assert.equal(pay.status, 201, JSON.stringify(pay.data));
  assert.equal(pay.data.charge.status, "PAID");
  assert.equal(pay.data.clinic.isActive, true);
  assert.equal(pay.data.clinic.status, "ACTIVE");
  assert.equal(pay.data.receiptEmail, "SIMULADO");
  assert.equal(pay.data.payment.receiptEmailStatus, "SIMULADO");

  // Fecha futura y monto invalido.
  const future = await call(state.superCookie, "POST", "/api/super-admin/billing/payments", {
    clinicId: state.clinicId, period: "2020-01", amount: 1, paidAt: "2999-01-01", method: "CASH", reactivate: false, sendReceipt: false,
  });
  assert.equal(future.status, 400);

  // Anular un cobro pendiente (sin pagos) y luego intentar pagarlo.
  await db.query(
    `INSERT INTO "SubscriptionCharge" (id, "clinicId", period, amount, "dueDate", status, "createdAt", "updatedAt")
     VALUES ($1, $2, '2020-02', 70000, NOW() AT TIME ZONE 'UTC' + INTERVAL '10 days', 'PENDING', NOW(), NOW())`,
    [`qa_${RUN}_void`, state.clinicId]
  );
  assert.equal((await call(state.superCookie, "POST", `/api/super-admin/billing/charges/qa_${RUN}_void/void`, { reason: "x" })).status, 400);
  const voided = await call(state.superCookie, "POST", `/api/super-admin/billing/charges/qa_${RUN}_void/void`, { reason: "Cobro duplicado" });
  assert.equal(voided.status, 200, JSON.stringify(voided.data));
  assert.equal(voided.data.charge.status, "VOID");
  const payVoid = await call(state.superCookie, "POST", "/api/super-admin/billing/payments", {
    clinicId: state.clinicId, period: "2020-02", amount: 70000, paidAt: new Date().toISOString().slice(0, 10), method: "CASH", reactivate: false, sendReceipt: false,
  });
  assert.equal(payVoid.status, 409);
  // No se anula un cobro pagado.
  assert.equal((await call(state.superCookie, "POST", `/api/super-admin/billing/charges/${state.overdueChargeId}/void`, { reason: "No corresponde" })).status, 409);

  const charges = await call(state.superCookie, "GET", `/api/super-admin/clinics/${state.clinicId}/charges`);
  assert.ok(charges.data.payments.some((p) => p.reference === "QA-123" && p.period === "2020-01"));
  const audit = await db.query(`SELECT action FROM "SuperAdminAuditLog" WHERE "clinicId" = $1`, [state.clinicId]);
  const actions = audit.rows.map((r) => r.action);
  for (const a of ["PAYMENT_RECORD", "CHARGE_VOID", "CHARGE_REMIND", "CHARGE_OVERDUE", "CLINIC_PAST_DUE"]) assert.ok(actions.includes(a), a);
});

test("pagos simultaneos sobre el mismo cobro: solo uno entra; sobrepago, fecha inexistente y periodo lejano se rechazan", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const pay = (body) =>
    call(state.superCookie, "POST", "/api/super-admin/billing/payments", {
      clinicId: state.clinicId, method: "TRANSFER", paidAt: today, reactivate: false, sendReceipt: false, ...body,
    });

  // 1) Cobro existente: 5 pagos completos a la vez (doble clic / reintento de red).
  const chargeId = `qa_${RUN}_race`;
  await db.query(
    `INSERT INTO "SubscriptionCharge" (id, "clinicId", period, amount, "dueDate", status, "createdAt", "updatedAt")
     VALUES ($1, $2, '2020-03', 30000, NOW() AT TIME ZONE 'UTC' + INTERVAL '5 days', 'PENDING', NOW(), NOW())`,
    [chargeId, state.clinicId]
  );
  const results = await Promise.all(Array.from({ length: 5 }, () => pay({ period: "2020-03", amount: 30000 })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409, 409], JSON.stringify(results.map((r) => [r.status, r.data?.error])));
  const sum = await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(amount), 0)::int AS total FROM "SubscriptionPayment" WHERE "chargeId" = $1`, [chargeId]);
  assert.deepEqual(sum.rows[0], { n: 1, total: 30000 });
  const audits = await db.query(
    `SELECT COUNT(*)::int AS n FROM "SuperAdminAuditLog" WHERE "clinicId" = $1 AND action = 'PAYMENT_RECORD' AND "after"::text LIKE $2`,
    [state.clinicId, `%${results.find((r) => r.status === 201).data.payment.id}%`]
  );
  assert.equal(audits.rows[0].n, 1);

  // 2) Cobro ya pagado: un pago mas -> 409; sobrepago explicito sin motivo -> 400; con motivo -> 201 (auditado).
  const extra = await pay({ period: "2020-03", amount: 5000 });
  assert.equal(extra.status, 409, JSON.stringify(extra.data));
  assert.equal((await pay({ period: "2020-03", amount: 5000, allowOverpayment: true })).status, 400);
  const over = await pay({ period: "2020-03", amount: 5000, allowOverpayment: true, note: "Pago duplicado del cliente, se devuelve el proximo mes" });
  assert.equal(over.status, 201, JSON.stringify(over.data));

  // 3) Monto mayor al saldo de un cobro con pago parcial -> 409.
  await db.query(
    `INSERT INTO "SubscriptionCharge" (id, "clinicId", period, amount, "dueDate", status, "createdAt", "updatedAt")
     VALUES ($1, $2, '2020-04', 30000, NOW() AT TIME ZONE 'UTC' + INTERVAL '5 days', 'PENDING', NOW(), NOW())`,
    [`qa_${RUN}_partial`, state.clinicId]
  );
  assert.equal((await pay({ period: "2020-04", amount: 10000 })).status, 201);
  assert.equal((await pay({ period: "2020-04", amount: 25000 })).status, 409);
  assert.equal((await pay({ period: "2020-04", amount: 20000 })).status, 201);

  // 4) Periodo sin cobro: varios pagos a la vez crean un solo cobro y un solo pago.
  const now = new Date();
  const ahead = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 4, 1)).toISOString().slice(0, 7);
  const price = Number((await db.query(`SELECT "monthlyPrice" FROM "Clinic" WHERE id = $1`, [state.clinicId])).rows[0].monthlyPrice) || 30000;
  const fresh = await Promise.all(Array.from({ length: 4 }, () => pay({ period: ahead, amount: price })));
  assert.equal(fresh.filter((r) => r.status === 201).length, 1, JSON.stringify(fresh.map((r) => [r.status, r.data?.error])));
  const freshRows = await db.query(
    `SELECT COUNT(DISTINCT c.id)::int AS charges, COUNT(p.id)::int AS payments
       FROM "SubscriptionCharge" c LEFT JOIN "SubscriptionPayment" p ON p."chargeId" = c.id
      WHERE c."clinicId" = $1 AND c.period = $2`,
    [state.clinicId, ahead]
  );
  assert.deepEqual(freshRows.rows[0], { charges: 1, payments: 1 });

  // 5) Fecha que no existe y periodo demasiado lejano.
  const badDate = await pay({ period: "2020-03", amount: 1, paidAt: "2026-02-31", allowOverpayment: true, note: "fecha imposible" });
  assert.equal(badDate.status, 400);
  const far = new Date(Date.UTC(now.getUTCFullYear() + 5, now.getUTCMonth(), 1)).toISOString().slice(0, 7);
  const farPay = await pay({ period: far, amount: 1000 });
  assert.equal(farPay.status, 400, JSON.stringify(farPay.data));
  const farRows = await db.query(`SELECT COUNT(*)::int AS n FROM "SubscriptionCharge" WHERE "clinicId" = $1 AND period = $2`, [state.clinicId, far]);
  assert.equal(farRows.rows[0].n, 0);
});

test("validacion: los errores de datos llegan en espanol (sin mensajes por defecto de zod en ingles)", async () => {
  const english = /Unrecognized key|Too small|Too big|Invalid input|Invalid option|expected/;
  const cases = [
    ["POST", "/api/super-admin/plans", { name: `${PREFIX}-val`, monthlyPrice: 1000, extra: 1 }],
    ["POST", "/api/super-admin/clinics", { name: "A" }],
    ["PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { rule: "OTRA" }],
    ["POST", "/api/super-admin/billing/payments", { clinicId: CENTRO, extra: true }],
  ];
  for (const [method, path, body] of cases) {
    const res = await call(state.superCookie, method, path, body);
    assert.equal(res.status, 400, `${path}: ${JSON.stringify(res.data)}`);
    assert.doesNotMatch(res.data.error, english, `${path}: ${res.data.error}`);
  }
});

test("restablecer clave de un usuario de la sede (y 404 si no es de esa sede)", async () => {
  const { rows } = await db.query(`SELECT id FROM "User" WHERE email = $1`, [state.adminEmail]);
  const ok = await call(state.superCookie, "POST", `/api/super-admin/clinics/${state.clinicId}/users/${rows[0].id}/reset-password`, {});
  assert.equal(ok.status, 200);
  assert.ok(ok.data.temporaryPassword);
  const other = await call(state.superCookie, "POST", `/api/super-admin/clinics/${CENTRO}/users/${rows[0].id}/reset-password`, {});
  assert.equal(other.status, 404);
  const must = await db.query(`SELECT "mustChangePassword" FROM "User" WHERE id = $1`, [rows[0].id]);
  assert.equal(must.rows[0].mustChangePassword, true);
});

// ------------------------------------------------------------------------------------------
// IA: pausa, cuota y registro de tokens
// ------------------------------------------------------------------------------------------

async function doctorCookie() {
  const cookie = await login(DOCTOR);
  assert.ok(cookie, "login doctor");
  const sel = await selectClinic(cookie, CENTRO);
  assert.equal(sel.status, 200);
  return sel.cookie;
}

const draft = (cookie) =>
  call(cookie, "POST", "/api/ai/evolution-draft", { notes: "Paciente con dolor lumbar de tres dias, sin fiebre. Indicaciones de reposo." });

test("IA pausada -> 429 AI_QUOTA_PAUSED; reanudada -> 200 y fila simulada en AiUsageLog", async () => {
  const cookie = await doctorCookie();
  const paused = await call(state.superCookie, "PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { paused: true, note: "QA" });
  assert.equal(paused.status, 200);
  assert.equal(paused.data.ai.paused, true);
  assert.equal(paused.data.ai.blocking, true);

  const blocked = await draft(cookie);
  assert.equal(blocked.status, 429, JSON.stringify(blocked.data));
  assert.equal(blocked.data.code, "AI_QUOTA_PAUSED");
  assert.match(blocked.data.error, /pausada/);

  const resumed = await call(state.superCookie, "PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { paused: false });
  assert.equal(resumed.data.ai.paused, false);
  const startedAt = new Date(Date.now() - 1000);
  const ok = await draft(cookie);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const rows = await db.query(
    `SELECT simulated, blocked, success, "totalTokens", feature FROM "AiUsageLog"
     WHERE "clinicId" = $1 AND feature = 'EVOLUTION_DRAFT' AND "createdAt" >= $2 ORDER BY "createdAt"`,
    [CENTRO, startedAt]
  );
  assert.ok(rows.rows.some((r) => r.simulated === true && r.success === true && r.totalTokens > 0), "fila simulada con tokens");
  const blockedRows = await db.query(`SELECT count(*)::int n FROM "AiUsageLog" WHERE "clinicId" = $1 AND blocked = true`, [CENTRO]);
  assert.ok(blockedRows.rows[0].n >= 1, "el bloqueo tambien queda registrado");
  await db.query(`DELETE FROM "AiUsageLog" WHERE "clinicId" = $1 AND model IN ('mock', '-') AND "createdAt" >= $2`, [CENTRO, new Date(Date.now() - 120_000)]);
});

test("cuota agotada: AVISAR no bloquea (200); PAUSAR explicito si bloquea (429)", async () => {
  const cookie = await doctorCookie();
  await db.query(
    `INSERT INTO "AiUsageLog" (id, "clinicId", feature, provider, model, "totalTokens", simulated, success, blocked, "usageMissing", "createdAt")
     VALUES ($1, $2, 'EVOLUTION_DRAFT', 'gemini', 'qa-gestion', 100, false, true, false, false, NOW() AT TIME ZONE 'UTC')`,
    [`qa_${RUN}_usage`, CENTRO]
  );
  const avisar = await call(state.superCookie, "PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { quotaOverride: 1, rule: "AVISAR" });
  assert.equal(avisar.status, 200);
  assert.equal(avisar.data.ai.level, "excedida");
  assert.equal(avisar.data.ai.blocking, false);
  assert.equal((await draft(cookie)).status, 200);

  const pausar = await call(state.superCookie, "PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, { rule: "PAUSAR" });
  assert.equal(pausar.data.ai.blocking, true);
  const blocked = await draft(cookie);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.code, "AI_QUOTA_PAUSED");

  // Volver a como estaba.
  await call(state.superCookie, "PATCH", `/api/super-admin/clinics/${CENTRO}/ai`, {
    quotaOverride: state.centroBefore.aiTokenQuotaOverride,
    rule: state.centroBefore.aiQuotaRule,
    paused: state.centroBefore.aiPaused,
  });
  await db.query(`DELETE FROM "AiUsageLog" WHERE "clinicId" = $1 AND model IN ('mock', '-') AND "createdAt" >= $2`, [CENTRO, new Date(Date.now() - 120_000)]);
});

// ------------------------------------------------------------------------------------------
// Resumen y consumo de IA: coherencia
// ------------------------------------------------------------------------------------------

test("consumo de IA: la suma por funcion y por dia es el total del mes; settings validados", async () => {
  const board = await call(state.superCookie, "GET", "/api/super-admin/ai-usage");
  assert.equal(board.status, 200);
  const { kpis, byFeature, byDay, byClient } = board.data;
  assert.equal(byFeature.reduce((s, f) => s + f.tokens, 0), kpis.tokens);
  assert.equal(byDay.reduce((s, d) => s + d.tokens, 0), kpis.tokens);
  assert.equal(byClient.reduce((s, c) => s + c.tokens, 0) <= kpis.tokens, true);
  assert.ok(byDay.length >= 28);
  const csv = await call(state.superCookie, "GET", "/api/super-admin/ai-usage?format=csv");
  assert.match(csv.headers.get("content-type"), /text\/csv/);

  const settings = await call(state.superCookie, "GET", "/api/super-admin/ai-usage/settings");
  assert.equal(settings.status, 200);
  assert.equal((await call(state.superCookie, "PATCH", "/api/super-admin/ai-usage/settings", { warnThresholdPct: 10 })).status, 400);
  assert.equal((await call(state.superCookie, "PATCH", "/api/super-admin/ai-usage/settings", {})).status, 400);
});

test("resumen: estados suman el total de clientes y KPI coherentes", async () => {
  const res = await call(state.superCookie, "GET", "/api/super-admin/gestion/resumen");
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const { states, kpis, mrrSeries, requiresAction } = res.data;
  const { rows } = await db.query(`SELECT count(*)::int n FROM "Clinic"`);
  assert.equal(states.activo + states.prueba + states.vencido + states.suspendido, rows[0].n);
  assert.equal(kpis.activos, states.activo);
  assert.equal(kpis.enPrueba, states.prueba);
  assert.equal(mrrSeries.length, 6);
  assert.ok(Array.isArray(requiresAction));
});

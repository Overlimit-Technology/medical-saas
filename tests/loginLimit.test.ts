// PS07: límite de intentos de inicio de sesión.
// - Unitarias: la regla de bloqueo (computeLock).
// - Contra la base: contador, bloqueo, aviso y desbloqueo con una cuenta temporal.
// - HTTP (si hay servidor en BASE_URL, por defecto http://localhost:3000): /api/auth/login y /api/users/[id]/security.
// Ejecutar: npm run test:login-limit
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { computeLock, hashLoginEmail, lockedUntilFor, registerLoginFailure, registerLoginSuccess, resetLoginCounter, type LoginLimits } from "../src/server/auth/loginRateLimit";
import { hashPassword } from "../src/lib/password";
import { prisma } from "../src/lib/prisma";

const L: LoginLimits = { maxFails: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000, ipMaxFails: 30 };
const t0 = new Date("2026-12-04T12:00:00Z");
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
/** Intentos de más nuevo a más viejo. */
const rows = (...items: Array<[number, boolean]>) => items.map(([m, success]) => ({ createdAt: at(m), success })).reverse();

// ---------- Unitarias ----------

test("computeLock: 4 fallos no bloquean; el 5.º bloquea 15 minutos desde ese fallo", () => {
  assert.equal(computeLock(rows([0, false], [1, false], [2, false], [3, false]), at(3), L), null);
  const until = computeLock(rows([0, false], [1, false], [2, false], [3, false], [4, false]), at(4), L);
  assert.deepEqual(until, at(19));
});

test("computeLock: un ingreso correcto reinicia el contador", () => {
  assert.equal(computeLock(rows([0, false], [1, false], [2, true], [3, false], [4, false], [5, false]), at(5), L), null);
});

test("computeLock: fallos repartidos en más de 15 minutos no bloquean", () => {
  assert.equal(computeLock(rows([0, false], [5, false], [10, false], [15, false], [20, false]), at(20), L), null);
});

test("computeLock: el bloqueo vence solo", () => {
  const r = rows([0, false], [1, false], [2, false], [3, false], [4, false]);
  assert.ok(computeLock(r, at(18), L));
  assert.equal(computeLock(r, at(19), L), null);
});

test("hashLoginEmail: no guarda el correo y no distingue mayúsculas ni espacios", () => {
  const h = hashLoginEmail("Ana.Perez@Correo.cl ");
  assert.equal(h, hashLoginEmail("ana.perez@correo.cl"));
  assert.doesNotMatch(h, /ana|correo/);
});

// ---------- Contra la base ----------

const CENTRO = "seed_cm_clinic_centro";
const PASSWORD = "Prueba-Bloqueo-2026!";
const stamp = Date.now();
const EMAIL = `zz.bloqueo.${stamp}@medigest.test`;
const GHOST = `zz.noexiste.${stamp}@medigest.test`;
let userId = "";

before(async () => {
  const user = await prisma.user.create({
    data: {
      email: EMAIL,
      passwordHash: await hashPassword(PASSWORD),
      role: "SECRETARY",
      status: "ACTIVE",
      permissions: ["AGENDA"],
      clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
    },
  });
  userId = user.id;
});

after(async () => {
  await prisma.loginAttempt.deleteMany({ where: { emailHash: { in: [hashLoginEmail(EMAIL), hashLoginEmail(GHOST)] } } });
  await prisma.loginAttempt.deleteMany({ where: { ip: { startsWith: "203.0.113." } } });
  await prisma.auditLog.deleteMany({ where: { actorId: userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

test("base: 5 fallos bloquean la cuenta, guardan lockedUntil, registran y avisan una sola vez", async () => {
  const notified: string[] = [];
  const notify = async (to: string) => {
    notified.push(to);
  };
  for (let i = 0; i < 4; i++) {
    const r = await registerLoginFailure({ email: EMAIL, ip: "198.51.100.7", notify });
    assert.equal(r.lockedUntil, null, `fallo ${i + 1}`);
  }
  const fifth = await registerLoginFailure({ email: EMAIL, ip: "198.51.100.7", notify });
  assert.ok(fifth.lockedUntil);
  assert.ok(await lockedUntilFor(EMAIL));
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assert.ok(user.lockedUntil);
  const audit = await prisma.auditLog.findMany({ where: { actorId: userId, action: "account_locked" } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].security, true);
  // Un sexto fallo durante el bloqueo no repite el aviso.
  await registerLoginFailure({ email: EMAIL, ip: "198.51.100.7", notify });
  assert.deepEqual(notified, [EMAIL]);
  // El correo no queda en claro en la tabla.
  const stored = await prisma.loginAttempt.findFirst({ where: { emailHash: hashLoginEmail(EMAIL) } });
  assert.ok(stored);
  assert.ok(!JSON.stringify(stored).includes(EMAIL));
});

test("base: desbloquear por Administración reinicia el contador", async () => {
  await resetLoginCounter({ email: EMAIL, userId, kind: "unlock" });
  assert.equal(await lockedUntilFor(EMAIL), null);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).lockedUntil, null);
});

test("base: un correo que no existe se bloquea igual (no revela si la cuenta existe)", async () => {
  for (let i = 0; i < 5; i++) await registerLoginFailure({ email: GHOST, ip: null, notify: async () => undefined });
  assert.ok(await lockedUntilFor(GHOST));
});

test("base: un ingreso correcto reinicia el contador", async () => {
  for (let i = 0; i < 4; i++) await registerLoginFailure({ email: EMAIL, ip: null, notify: async () => undefined });
  await registerLoginSuccess({ email: EMAIL, ip: null, userId });
  const r = await registerLoginFailure({ email: EMAIL, ip: null, notify: async () => undefined });
  assert.equal(r.lockedUntil, null);
  await resetLoginCounter({ email: EMAIL, userId, kind: "unlock" });
});

// ---------- HTTP ----------

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
async function serverUp() {
  try {
    const res = await fetch(`${BASE}/api/auth/me`, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}
let upCache: Promise<boolean> | null = null;
/** Omite la prueba si no hay servidor levantado. */
async function needServer(t: { skip: (msg: string) => void }) {
  upCache ??= serverUp();
  if (await upCache) return true;
  t.skip(`sin servidor en ${BASE}`);
  return false;
}

const login = (email: string, password: string, ip: string) =>
  fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email, password }),
  });

test("HTTP: 6 intentos fallidos bloquean; la clave correcta sigue rechazada; al vencer entra", async (t) => {
  if (!(await needServer(t))) return;
  const ip = "203.0.113.10";
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await login(EMAIL, "mala-clave", ip)).status);
  assert.deepEqual(statuses, [401, 401, 401, 401, 429]);
  const sixth = await login(EMAIL, "mala-clave", ip);
  assert.equal(sixth.status, 429);
  const blocked = await login(EMAIL, PASSWORD, ip);
  assert.equal(blocked.status, 429, "la clave correcta durante el bloqueo sigue rechazada");
  const body = await blocked.json();
  assert.equal(body.code, "LOCKED");
  assert.equal(blocked.headers.get("set-cookie"), null);
  // Simula que pasaron 31 minutos.
  await prisma.loginAttempt.updateMany({
    where: { emailHash: hashLoginEmail(EMAIL) },
    data: { createdAt: new Date(Date.now() - 31 * 60_000) },
  });
  const ok = await login(EMAIL, PASSWORD, ip);
  assert.equal(ok.status, 200);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).lockedUntil, null);
});

test("HTTP: el mismo mensaje para una cuenta bloqueada que existe y una que no existe", async (t) => {
  if (!(await needServer(t))) return;
  const ip = "203.0.113.11";
  const ghost = `zz.otro.${stamp}@medigest.test`;
  let last: Response | null = null;
  for (let i = 0; i < 5; i++) last = await login(ghost, "mala-clave", ip);
  assert.equal(last!.status, 429);
  const ghostBody = await last!.json();
  for (let i = 0; i < 5; i++) last = await login(EMAIL, "mala-clave", ip);
  const realBody = await last!.json();
  assert.equal(ghostBody.message, realBody.message);
  await prisma.loginAttempt.deleteMany({ where: { emailHash: hashLoginEmail(ghost) } });
  await resetLoginCounter({ email: EMAIL, userId, kind: "unlock" });
});

test("HTTP: límite por IP responde 429 sin importar la cuenta", async (t) => {
  if (!(await needServer(t))) return;
  const ip = "203.0.113.12";
  // Siembra 30 fallos desde esa IP con correos distintos.
  await prisma.loginAttempt.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({ emailHash: hashLoginEmail(`zz.ip.${i}.${stamp}@x.test`), ip, success: false })),
  });
  const res = await login(EMAIL, PASSWORD, ip);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, "IP_LIMITED");
  // Desde otra IP la misma cuenta entra.
  assert.equal((await login(EMAIL, PASSWORD, "203.0.113.13")).status, 200);
});

const SEED_PASSWORD = "Test1234!"; // cuentas de prueba del seed (docs/CUENTAS-DE-PRUEBA.md)
async function sessionFor(email: string) {
  const res = await login(email, SEED_PASSWORD, "203.0.113.50");
  assert.equal(res.status, 200, `login ${email}`);
  let cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ clinicId: CENTRO }),
  });
  cookie = [cookie, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  return cookie;
}

test("HTTP: Administración ve el bloqueo y desbloquea; queda en el historial", async (t) => {
  if (!(await needServer(t))) return;
  for (let i = 0; i < 5; i++) await registerLoginFailure({ email: EMAIL, ip: null, notify: async () => undefined });
  const admin = await sessionFor("admin.sede.test@medigest.test");
  const state = await (await fetch(`${BASE}/api/users/${userId}/security`, { headers: { cookie: admin } })).json();
  assert.equal(state.locked, true);
  const res = await fetch(`${BASE}/api/users/${userId}/security`, {
    method: "POST",
    headers: { cookie: admin, "content-type": "application/json" },
    body: JSON.stringify({ action: "unlock" }),
  });
  assert.equal(res.status, 200);
  assert.equal(await lockedUntilFor(EMAIL), null);
  const log = await prisma.auditLog.findFirst({ where: { clinicId: CENTRO, action: "account_unlocked", entityId: userId } });
  assert.ok(log);
  await prisma.auditLog.deleteMany({ where: { action: "account_unlocked", entityId: userId } });
});

test("HTTP: sin sesión 401, sin ser Administración 403, datos inválidos 400, de otra sede 404", async (t) => {
  if (!(await needServer(t))) return;
  assert.equal((await fetch(`${BASE}/api/users/${userId}/security`)).status, 401);
  const secretaria = await sessionFor("secretaria.centro.seed@medigest.test");
  assert.equal((await fetch(`${BASE}/api/users/${userId}/security`, { headers: { cookie: secretaria } })).status, 403);
  const admin = await sessionFor("admin.sede.test@medigest.test");
  const bad = await fetch(`${BASE}/api/users/${userId}/security`, {
    method: "POST",
    headers: { cookie: admin, "content-type": "application/json" },
    body: JSON.stringify({ action: "borrar" }),
  });
  assert.equal(bad.status, 400);
  // Una persona que solo es de otra sede (o un id inexistente) responde 404.
  const other = await prisma.user.findFirst({
    where: { isSuperAdmin: false, clinicMemberships: { some: { status: "ACTIVE" }, none: { clinicId: CENTRO } } },
    select: { id: true },
  });
  const targetId = other?.id ?? "no-existe";
  assert.equal((await fetch(`${BASE}/api/users/${targetId}/security`, { headers: { cookie: admin } })).status, 404);
});

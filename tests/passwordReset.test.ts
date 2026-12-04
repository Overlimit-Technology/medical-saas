// PS08: recuperación de contraseña del equipo y cierre de sesiones.
// Unitarias + contra la base (cuenta temporal) + HTTP si hay servidor en BASE_URL (por defecto http://localhost:3000).
// Ejecutar: npm run test:password-reset
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  confirmPasswordReset,
  hashResetToken,
  isResetTokenUsable,
  newResetToken,
  passwordPolicyError,
  requestPasswordReset,
} from "../src/server/auth/passwordReset";
import { sessionVersionMatches } from "../src/server/auth/requireSession";
import { hashPassword, verifyPassword } from "../src/lib/password";
import { hashLoginEmail } from "../src/server/auth/loginRateLimit";
import { prisma } from "../src/lib/prisma";

// ---------- Unitarias ----------

test("token: aleatorio, largo y guardado solo como hash", () => {
  const a = newResetToken();
  const b = newResetToken();
  assert.notEqual(a, b);
  assert.ok(a.length >= 40);
  assert.equal(hashResetToken(a), hashResetToken(a));
  assert.notEqual(hashResetToken(a), a);
  assert.match(hashResetToken(a), /^[0-9a-f]{64}$/);
});

test("política: mínimo 8 caracteres", () => {
  assert.ok(passwordPolicyError("corta"));
  assert.equal(passwordPolicyError("suficiente"), null);
});

test("versión de sesión: las cookies sin versión valen como 0", () => {
  assert.equal(sessionVersionMatches(undefined, 0), true);
  assert.equal(sessionVersionMatches(undefined, 1), false);
  assert.equal(sessionVersionMatches(2, 2), true);
  assert.equal(sessionVersionMatches(1, 2), false);
});

// ---------- Contra la base ----------

const CENTRO = "seed_cm_clinic_centro";
const stamp = Date.now();
const EMAIL = `zz.recuperar.${stamp}@medigest.test`;
const OLD_PASSWORD = "Clave-Antigua-2026!";
const NEW_PASSWORD = "Clave-Nueva-2026!";
let userId = "";

type Mail = { to: string; subject: string; html: string; text: string };
function mailbox() {
  const box: Mail[] = [];
  const mail = async (m: Mail) => {
    box.push(m);
  };
  return { box, mail };
}
const tokenFrom = (m: Mail) => {
  const match = m.text.match(/restablecer-clave\/([A-Za-z0-9_-]+)/);
  assert.ok(match, "el correo trae el enlace");
  return match[1];
};

before(async () => {
  const user = await prisma.user.create({
    data: {
      email: EMAIL,
      passwordHash: await hashPassword(OLD_PASSWORD),
      role: "SECRETARY",
      status: "ACTIVE",
      permissions: ["AGENDA"],
      clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
    },
  });
  userId = user.id;
});

after(async () => {
  await prisma.passwordResetToken.deleteMany({ where: { userId } });
  await prisma.loginAttempt.deleteMany({ where: { emailHash: hashLoginEmail(EMAIL) } });
  await prisma.auditLog.deleteMany({ where: { actorId: userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

test("base: pedir el enlace envía un correo con un token de un solo uso que vence en 30 minutos", async () => {
  const { box, mail } = mailbox();
  const r = await requestPasswordReset({ email: EMAIL.toUpperCase(), ip: "198.51.100.20", origin: "https://app.ejemplo.test", mail });
  assert.equal(r.sent, true);
  assert.equal(box.length, 1);
  assert.equal(box[0].to, EMAIL);
  const token = tokenFrom(box[0]);
  assert.match(box[0].text, /^.*https:\/\/app\.ejemplo\.test\/restablecer-clave\//m);
  const row = await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: hashResetToken(token) } });
  const minutes = (row.expiresAt.getTime() - row.createdAt.getTime()) / 60_000;
  assert.equal(Math.round(minutes), 30);
  assert.ok(!JSON.stringify(row).includes(token), "el token no se guarda en claro");
  assert.equal(await isResetTokenUsable(token), true);
  const audit = await prisma.auditLog.findFirst({ where: { actorId: userId, action: "password_reset_requested" } });
  assert.ok(audit?.security);
});

test("base: pedir otro enlace anula el anterior (solo vale el último)", async () => {
  const first = mailbox();
  await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail: first.mail });
  const second = mailbox();
  await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail: second.mail });
  assert.equal(await isResetTokenUsable(tokenFrom(first.box[0])), false);
  assert.equal(await isResetTokenUsable(tokenFrom(second.box[0])), true);
});

test("base: más de 3 solicitudes en una hora no envían más correos", async () => {
  const { box, mail } = mailbox();
  const r = await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail });
  assert.equal(r.sent, false);
  assert.equal(box.length, 0);
  await prisma.passwordResetToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
});

test("base: correo que no existe o cuenta inactiva no envían nada", async () => {
  const { box, mail } = mailbox();
  assert.equal((await requestPasswordReset({ email: `zz.nadie.${stamp}@medigest.test`, ip: null, origin: "http://x", mail })).sent, false);
  await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
  assert.equal((await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail })).sent, false);
  await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
  assert.equal(box.length, 0);
});

test("base: confirmar cambia la contraseña, sube la versión de sesión y el token no se puede reusar", async () => {
  const { box, mail } = mailbox();
  await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail });
  const token = tokenFrom(box[0]);
  const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true } });
  const notices = mailbox();
  await confirmPasswordReset({ token, password: NEW_PASSWORD, ip: null, mail: notices.mail });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true, passwordHash: true } });
  assert.equal(user.sessionVersion, before.sessionVersion + 1);
  assert.ok(await verifyPassword(NEW_PASSWORD, user.passwordHash!));
  assert.equal(notices.box.length, 1, "aviso «tu contraseña cambió»");
  await assert.rejects(confirmPasswordReset({ token, password: "Otra-Clave-2026!", ip: null, mail: notices.mail }), /no es válido/);
  assert.ok(await prisma.auditLog.findFirst({ where: { actorId: userId, action: "password_reset" } }));
});

test("base: un enlace vencido o una contraseña corta no sirven", async () => {
  const { box, mail } = mailbox();
  await requestPasswordReset({ email: EMAIL, ip: null, origin: "http://x", mail });
  const token = tokenFrom(box[0]);
  await assert.rejects(confirmPasswordReset({ token, password: "corta", ip: null, mail }), /al menos 8/);
  await prisma.passwordResetToken.update({ where: { tokenHash: hashResetToken(token) }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(confirmPasswordReset({ token, password: NEW_PASSWORD, ip: null, mail }), /no es válido/);
  await assert.rejects(confirmPasswordReset({ token: "inventado-123456789", password: NEW_PASSWORD, ip: null, mail }), /no es válido/);
});

// ---------- HTTP ----------

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
let upCache: Promise<boolean> | null = null;
async function needServer(t: { skip: (msg: string) => void }) {
  upCache ??= fetch(`${BASE}/api/auth/me`, { signal: AbortSignal.timeout(3000) }).then(
    (r) => r.status > 0,
    () => false,
  );
  if (await upCache) return true;
  t.skip(`sin servidor en ${BASE}`);
  return false;
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("HTTP: la solicitud responde igual exista o no la cuenta; un correo inválido da 400", async (t) => {
  if (!(await needServer(t))) return;
  await prisma.passwordResetToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
  const real = await post("/api/auth/password-reset/request", { email: EMAIL }, { "x-forwarded-for": "203.0.113.30" });
  const ghost = await post("/api/auth/password-reset/request", { email: `zz.fantasma.${stamp}@medigest.test` }, { "x-forwarded-for": "203.0.113.30" });
  assert.equal(real.status, 200);
  assert.equal(ghost.status, 200);
  assert.deepEqual(await real.json(), await ghost.json());
  assert.equal((await post("/api/auth/password-reset/request", { email: "no-es-correo" })).status, 400);
  // Aunque el correo no pudo salir (sin GMAIL en local), el enlace quedó creado para la cuenta real.
  assert.ok(await prisma.passwordResetToken.findFirst({ where: { userId, usedAt: null, revokedAt: null } }));
});

test("HTTP: restablecer cierra la sesión abierta; el enlace no se reusa; entra con la contraseña nueva", async (t) => {
  if (!(await needServer(t))) return;
  // Sesión abierta con la contraseña actual.
  const login = await post("/api/auth/login", { email: EMAIL, password: NEW_PASSWORD }, { "x-forwarded-for": "203.0.113.31" });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.equal((await fetch(`${BASE}/api/clinics/my`, { headers: { cookie } })).status, 200);

  await prisma.passwordResetToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
  const { box, mail } = mailbox();
  await requestPasswordReset({ email: EMAIL, ip: null, origin: BASE, mail });
  const token = tokenFrom(box[0]);
  assert.equal((await fetch(`${BASE}/restablecer-clave/${token}`)).status, 200);

  const latest = "Clave-Final-2026!";
  const ok = await post("/api/auth/password-reset/confirm", { token, password: latest });
  assert.equal(ok.status, 200);
  assert.equal((await post("/api/auth/password-reset/confirm", { token, password: latest })).status, 400, "token reusado");
  assert.equal((await fetch(`${BASE}/api/clinics/my`, { headers: { cookie } })).status, 401, "la sesión vieja quedó inválida");
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ clinicId: CENTRO }),
  });
  assert.equal(sel.status, 401);
  const again = await post("/api/auth/login", { email: EMAIL, password: latest }, { "x-forwarded-for": "203.0.113.31" });
  assert.equal(again.status, 200);
  const fresh = again.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.equal((await fetch(`${BASE}/api/clinics/my`, { headers: { cookie: fresh } })).status, 200);
});

test("HTTP: confirmar con un token inventado o datos inválidos responde 400", async (t) => {
  if (!(await needServer(t))) return;
  assert.equal((await post("/api/auth/password-reset/confirm", { token: "inventado-123456789", password: "Clave-Valida-2026" })).status, 400);
  assert.equal((await post("/api/auth/password-reset/confirm", { nada: true })).status, 400);
});

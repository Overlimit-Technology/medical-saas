// PS06: segundo factor (TOTP RFC 6238) y códigos de recuperación.
// Unitarias + contra la base (cuentas temporales) + HTTP si hay servidor en BASE_URL (por defecto http://localhost:3000).
// Ejecutar: npm run test:2fa
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  hotp,
  totpCode,
  totpStep,
  verifyTotp,
} from "../src/server/auth/totp";
import {
  confirmTotpSetup,
  hashRecoveryCode,
  isTwoFactorRequired,
  recoveryCodeMatches,
  startTotpSetup,
  verifySecondFactor,
} from "../src/server/auth/twoFactor";
import { hashPassword } from "../src/lib/password";
import { hashLoginEmail } from "../src/server/auth/loginRateLimit";
import { prisma } from "../src/lib/prisma";

// ---------- Unitarias ----------

// RFC 6238, apéndice B (SHA-1): el secreto es el ASCII "12345678901234567890"; los códigos de 8 dígitos
// truncados a 6 son sus últimos 6 dígitos.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

test("RFC 6238: vectores oficiales (SHA-1, 6 dígitos)", () => {
  assert.equal(RFC_SECRET, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.equal(totpCode(RFC_SECRET, 59_000), "287082");
  assert.equal(totpCode(RFC_SECRET, 1_111_111_109_000), "081804");
  assert.equal(totpCode(RFC_SECRET, 1_234_567_890_000), "005924");
  assert.equal(totpCode(RFC_SECRET, 2_000_000_000_000), "279037");
  // RFC 4226, apéndice D (HOTP), contador 0 y 9.
  assert.equal(hotp(RFC_SECRET, 0), "755224");
  assert.equal(hotp(RFC_SECRET, 9), "520489");
});

test("base32: ida y vuelta, con espacios y minúsculas", () => {
  const raw = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 7]);
  const enc = base32Encode(raw);
  assert.deepEqual(base32Decode(enc), raw);
  assert.deepEqual(base32Decode(enc.toLowerCase().replace(/(.{4})/g, "$1 ")), raw);
  assert.throws(() => base32Decode("1!"), /inválido/);
});

test("verificación: acepta ±1 paso de desfase y rechaza ±2", () => {
  const now = 1_700_000_000_000;
  const step = totpStep(now);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), { now }), step);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), { now }), step - 1);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), { now }), step + 1);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 60_000), { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 60_000), { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, "12345", { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, "abcdef", { now }), null);
});

test("verificación: el mismo código (o uno anterior) no vale dos veces", () => {
  const now = 1_700_000_000_000;
  const code = totpCode(RFC_SECRET, now);
  const used = verifyTotp(RFC_SECRET, code, { now });
  assert.ok(used);
  assert.equal(verifyTotp(RFC_SECRET, code, { now, lastUsedStep: used }), null);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), { now, lastUsedStep: used }), null);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), { now, lastUsedStep: used }), used + 1);
});

test("códigos de recuperación: 10, únicos, formato XXXXX-XXXXX y hash que no revela el código", async () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const hash = await hashRecoveryCode(codes[0]);
  assert.ok(!hash.includes(codes[0].replace("-", "")));
  assert.equal(await recoveryCodeMatches(codes[0], hash), true);
  assert.equal(await recoveryCodeMatches(codes[0].toLowerCase().replace("-", " "), hash), true, "tolera minúsculas y separadores");
  assert.equal(await recoveryCodeMatches(codes[1], hash), false);
});

// ---------- Contra la base ----------

const CENTRO = "seed_cm_clinic_centro";
const stamp = Date.now();
const PASSWORD = "Clave-2FA-2026!";
const created: string[] = [];
let originalPolicy = false;

async function tempUser(prefix: string, role: "ADMIN" | "SECRETARY" | "DOCTOR") {
  const email = `zz.${prefix}.${stamp}@medigest.test`;
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(PASSWORD),
      role,
      status: "ACTIVE",
      permissions: ["AGENDA"],
      clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
    },
  });
  created.push(user.id);
  return user;
}

/** Activa el 2FA de una cuenta temporal y devuelve el secreto (para calcular códigos en la prueba). */
async function enable(user: { id: string; email: string }, now = Date.now()) {
  const setup = await startTotpSetup(user);
  const secret = setup.manualKey.replace(/\s/g, "");
  const { recoveryCodes } = await confirmTotpSetup({ userId: user.id, code: totpCode(secret, now), now: new Date(now) });
  return { secret, recoveryCodes };
}

async function setPolicy(value: boolean) {
  await prisma.clinicSettings.upsert({ where: { clinicId: CENTRO }, create: { clinicId: CENTRO, require2faForAdmins: value }, update: { require2faForAdmins: value } });
}

before(async () => {
  const s = await prisma.clinicSettings.findUnique({ where: { clinicId: CENTRO }, select: { require2faForAdmins: true } });
  originalPolicy = s?.require2faForAdmins === true;
});

after(async () => {
  // Siempre deja la política de la sede como estaba (otras pruebas entran con la cuenta de Administración).
  await setPolicy(originalPolicy);
  const users = await prisma.user.findMany({ where: { id: { in: created } }, select: { email: true } });
  await prisma.loginAttempt.deleteMany({ where: { emailHash: { in: users.map((u) => hashLoginEmail(u.email)) } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: created } }, { entityId: { in: created } }] } });
  await prisma.user.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

test("base: activar exige un código correcto; el secreto queda cifrado y salen 10 códigos de recuperación", async () => {
  const user = await tempUser("tfa.alta", "SECRETARY");
  const setup = await startTotpSetup(user);
  assert.match(setup.qrDataUrl, /^data:image\/png;base64,/);
  const secret = setup.manualKey.replace(/\s/g, "");
  const row = await prisma.userTotp.findUniqueOrThrow({ where: { userId: user.id } });
  assert.ok(!row.secret.includes(secret), "el secreto no se guarda en claro");
  assert.equal(row.enabledAt, null);
  await assert.rejects(confirmTotpSetup({ userId: user.id, code: "000000" }), /no coincide/);
  const { recoveryCodes } = await confirmTotpSetup({ userId: user.id, code: totpCode(secret) });
  assert.equal(recoveryCodes.length, 10);
  assert.equal(await prisma.userRecoveryCode.count({ where: { userId: user.id, usedAt: null } }), 10);
  assert.ok((await prisma.userTotp.findUniqueOrThrow({ where: { userId: user.id } })).enabledAt);
  await assert.rejects(startTotpSetup(user), /ya está activo/);
});

test("base: verificar no acepta el mismo código dos veces; un código de recuperación sirve una sola vez", async () => {
  const user = await tempUser("tfa.verif", "DOCTOR");
  const t0 = Date.now();
  const { secret, recoveryCodes } = await enable(user, t0);
  // El código de la activación ya se usó.
  assert.equal((await verifySecondFactor(user.id, totpCode(secret, t0), new Date(t0))).ok, false);
  const next = t0 + 30_000;
  assert.equal((await verifySecondFactor(user.id, totpCode(secret, next), new Date(next))).ok, true);
  assert.equal((await verifySecondFactor(user.id, totpCode(secret, next), new Date(next))).ok, false, "reuso");
  const r1 = await verifySecondFactor(user.id, recoveryCodes[3]);
  assert.deepEqual(r1, { ok: true, method: "recovery", recoveryLeft: 9 });
  assert.equal((await verifySecondFactor(user.id, recoveryCodes[3])).ok, false, "recuperación reusada");
  assert.equal((await verifySecondFactor(user.id, "ZZZZZ-ZZZZZ")).ok, false);
});

test("base: política — super-admin siempre; Administración solo si la sede lo exige; el resto nunca", async () => {
  const admin = await tempUser("tfa.politica", "ADMIN");
  const doctor = await tempUser("tfa.politica.doc", "DOCTOR");
  await setPolicy(false);
  assert.equal(await isTwoFactorRequired({ id: admin.id, role: "ADMIN", isSuperAdmin: false }), false);
  await setPolicy(true);
  assert.equal(await isTwoFactorRequired({ id: admin.id, role: "ADMIN", isSuperAdmin: false }), true);
  assert.equal(await isTwoFactorRequired({ id: doctor.id, role: "DOCTOR", isSuperAdmin: false }), false);
  assert.equal(await isTwoFactorRequired({ id: doctor.id, role: "DOCTOR", isSuperAdmin: true }), true);
  await setPolicy(originalPolicy);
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

/** Cookies del navegador de prueba. */
class Jar {
  private map = new Map<string, string>();
  constructor(private ip: string) {}
  take(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const [name, ...rest] = pair.split("=");
      const value = rest.join("=");
      const expired = attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a.trim()));
      if (!value || expired) this.map.delete(name.trim());
      else this.map.set(name.trim(), value);
    }
    return res;
  }
  has(name: string) {
    return this.map.has(name);
  }
  drop(name: string) {
    this.map.delete(name);
  }
  header() {
    return Array.from(this.map, ([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(path: string, init: { method?: string; body?: unknown; redirect?: RequestRedirect } = {}) {
    return this.take(
      await fetch(`${BASE}${path}`, {
        method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
        redirect: init.redirect ?? "follow",
        headers: { cookie: this.header(), "content-type": "application/json", "x-forwarded-for": this.ip },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      }),
    );
  }
}

test("HTTP: sin 2FA entra directo; con 2FA pide el código y no crea la sesión hasta verificarlo", async (t) => {
  if (!(await needServer(t))) return;
  const user = await tempUser("tfa.http", "SECRETARY");
  const plain = new Jar("203.0.113.60");
  const r0 = await plain.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  assert.equal(r0.status, 200);
  assert.ok(plain.has("mg_session"));

  const t0 = Date.now();
  const { secret, recoveryCodes } = await enable(user, t0);

  const jar = new Jar("203.0.113.61");
  const r1 = await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(j1.mfaRequired, true);
  assert.equal(j1.canRemember, true);
  assert.equal(jar.has("mg_session"), false, "sin sesión antes del código");
  assert.ok(jar.has("mg_mfa"));
  assert.equal((await jar.req("/api/clinics/my")).status, 401);

  const bad = await jar.req("/api/auth/login/verify", { body: { code: "000000" } });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).code, "INVALID_CODE");

  const ok = await jar.req("/api/auth/login/verify", { body: { code: totpCode(secret, t0 + 30_000) } });
  assert.equal(ok.status, 200);
  assert.ok(jar.has("mg_session"));
  assert.equal(jar.has("mg_mfa"), false);
  assert.equal((await jar.req("/api/clinics/my")).status, 200);
  assert.equal((await jar.req("/api/auth/login/verify", { body: { code: totpCode(secret, t0 + 30_000) } })).status, 401, "sin paso pendiente");

  // Con un código de recuperación también entra (una vez).
  const rec = new Jar("203.0.113.62");
  await rec.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  const rr = await rec.req("/api/auth/login/verify", { body: { code: recoveryCodes[0] } });
  assert.equal(rr.status, 200);
  const jr = await rr.json();
  assert.equal(jr.usedRecoveryCode, true);
  assert.equal(jr.recoveryLeft, 9);
});

test("HTTP: «Recordar este equipo» evita el código 30 días; cambiar la contraseña lo invalida", async (t) => {
  if (!(await needServer(t))) return;
  const user = await tempUser("tfa.recordar", "DOCTOR");
  const t0 = Date.now();
  const { secret } = await enable(user, t0);
  const jar = new Jar("203.0.113.63");
  await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  const v = await jar.req("/api/auth/login/verify", { body: { code: totpCode(secret, t0 + 30_000), remember: true } });
  assert.equal(v.status, 200);
  assert.ok(jar.has("mg_mfa_trust"));

  jar.drop("mg_session");
  const again = await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  const ja = await again.json();
  assert.equal(ja.mfaRequired, undefined, "equipo recordado: entra sin código");
  assert.ok(jar.has("mg_session"));

  // Otra contraseña sube la versión de sesión: el equipo deja de estar recordado.
  await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
  jar.drop("mg_session");
  const after = await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  assert.equal((await after.json()).mfaRequired, true);
});

test("HTTP: 5 códigos equivocados bloquean la cuenta como 5 contraseñas equivocadas", async (t) => {
  if (!(await needServer(t))) return;
  const user = await tempUser("tfa.bloqueo", "SECRETARY");
  await enable(user);
  const jar = new Jar("203.0.113.64");
  await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await jar.req("/api/auth/login/verify", { body: { code: "111111" } })).status);
  assert.deepEqual(statuses, [401, 401, 401, 401, 429]);
  const login = await jar.req("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
  assert.equal(login.status, 429);
});

test("HTTP: con la política activa, Administración sin 2FA solo puede configurarlo; al activarlo sigue normal", async (t) => {
  if (!(await needServer(t))) return;
  const admin = await tempUser("tfa.obligatorio", "ADMIN");
  await setPolicy(true);
  try {
    const jar = new Jar("203.0.113.65");
    const r = await jar.req("/api/auth/login", { body: { email: admin.email, password: PASSWORD } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).user.mfaSetup, true);

    const page = await jar.req("/inicio", { redirect: "manual" });
    assert.ok([302, 307].includes(page.status));
    assert.match(page.headers.get("location") ?? "", /\/configurar-2fa$/);
    assert.equal((await jar.req("/configurar-2fa", { redirect: "manual" })).status, 200);
    assert.equal((await jar.req("/api/clinics/select", { body: { clinicId: CENTRO } })).status, 403);

    const status = await (await jar.req("/api/auth/two-factor")).json();
    assert.equal(status.required, true);
    assert.equal(status.enabled, false);

    const setup = await (await jar.req("/api/auth/two-factor/setup", { body: {} })).json();
    assert.ok(setup.qrDataUrl && setup.manualKey);
    const enable = await jar.req("/api/auth/two-factor/enable", { body: { code: totpCode(setup.manualKey.replace(/\s/g, "")) } });
    assert.equal(enable.status, 200);
    assert.equal((await enable.json()).recoveryCodes.length, 10);
    assert.equal((await jar.req("/api/clinics/select", { body: { clinicId: CENTRO } })).status, 200);

    // Con el 2FA obligatorio no se puede desactivar.
    const off = await jar.req("/api/auth/two-factor/disable", { body: { password: PASSWORD } });
    assert.equal(off.status, 403);
  } finally {
    await setPolicy(originalPolicy);
  }
});

test("HTTP: Administración reinicia el 2FA de otra persona (queda auditado) y la política exige el propio primero", async (t) => {
  if (!(await needServer(t))) return;
  const target = await tempUser("tfa.reinicio", "DOCTOR");
  await enable(target);
  const admin = await tempUser("tfa.reinicio.admin", "ADMIN");
  const jar = new Jar("203.0.113.66");
  assert.equal((await jar.req("/api/auth/login", { body: { email: admin.email, password: PASSWORD } })).status, 200);
  assert.equal((await jar.req("/api/clinics/select", { body: { clinicId: CENTRO } })).status, 200);

  const before = await (await jar.req(`/api/users/${target.id}/security`)).json();
  assert.equal(before.twoFactorEnabled, true);
  const reset = await jar.req(`/api/users/${target.id}/security`, { body: { action: "reset2fa" } });
  assert.equal(reset.status, 200);
  assert.equal(await prisma.userTotp.count({ where: { userId: target.id } }), 0);
  assert.equal(await prisma.userRecoveryCode.count({ where: { userId: target.id } }), 0);
  assert.ok(await prisma.auditLog.findFirst({ where: { actorId: admin.id, action: "two_factor_reset", entityId: target.id } }));
  assert.equal((await jar.req(`/api/users/${admin.id}/security`, { body: { action: "reset2fa" } })).status, 400, "el propio no");

  // Exigirlo sin tener el propio activo responde 409.
  const p = await jar.req("/api/clinic-settings/two-factor", { method: "PATCH", body: { require2faForAdmins: true } });
  assert.equal(p.status, 409);
  const g = await (await jar.req("/api/clinic-settings/two-factor")).json();
  assert.equal(g.require2faForAdmins, originalPolicy);
});

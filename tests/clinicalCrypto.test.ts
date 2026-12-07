// PS09: cifrado de datos clínicos con versión de clave, rotación y registro de control.
// Unitarias + contra la base (registro de control; se restaura al final) + HTTP si hay servidor en BASE_URL.
// Ejecutar: npm run test:clinical-crypto
import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import {
  ClinicalKeyError,
  clinicalKeyId,
  clinicalKeyStatus,
  decryptField,
  encryptField,
  isEncrypted,
  needsReencrypt,
  parseClinicalKey,
  reencryptField,
  setClinicalKeyMismatch,
} from "../src/server/security/fieldCrypto";
import { clinicalCryptoStatus, ensureClinicalKeyReady, resetClinicalCryptoCache } from "../src/server/security/clinicalCanary";
import { rotateClinicalKey } from "../scripts/rotate-clinical-key";
import { ConsultationsService } from "../src/server/consultations/ConsultationsService";
import { prisma } from "../src/lib/prisma";

const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");
const original = { key: process.env.CLINICAL_DATA_KEY, prev: process.env.CLINICAL_DATA_KEY_PREVIOUS };

function useKeys(current: string | undefined, previous?: string) {
  if (current === undefined) delete process.env.CLINICAL_DATA_KEY;
  else process.env.CLINICAL_DATA_KEY = current;
  if (previous === undefined) delete process.env.CLINICAL_DATA_KEY_PREVIOUS;
  else process.env.CLINICAL_DATA_KEY_PREVIOUS = previous;
  setClinicalKeyMismatch(false);
  resetClinicalCryptoCache();
}

/** Valor en el formato v1 (sin versión), como lo escribía la app antes de PS09. */
function legacyV1(plain: string, keyB64: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyB64, "base64"), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ClinicalKeyError ? e.code : `otro:${(e as Error).message}`;
  }
  return "sin error";
};

// ---------- Unitarias ----------

test("clave: 32 bytes en base64 (estándar o url); cualquier otra cosa es inválida con error explícito", () => {
  assert.ok(parseClinicalKey(KEY_A));
  assert.ok(parseClinicalKey(Buffer.from(KEY_A, "base64").toString("base64url")));
  // Sin el "=" final (se pierde al copiarla) es la misma clave; con bits de más en el último carácter, no.
  assert.deepEqual(parseClinicalKey(KEY_A.replace(/=$/, "")), parseClinicalKey(KEY_A));
  const noisy = KEY_A.slice(0, 42) + String.fromCharCode(KEY_A.charCodeAt(42) + 1);
  assert.equal(parseClinicalKey(noisy), null);
  assert.equal(parseClinicalKey("corta"), null);
  assert.equal(parseClinicalKey(randomBytes(16).toString("base64")), null);
  assert.equal(parseClinicalKey(randomBytes(32).toString("hex")), null);
  assert.equal(parseClinicalKey(`${KEY_A.slice(0, 40)}!!!=`), null);

  useKeys(undefined);
  assert.equal(clinicalKeyStatus(), "missing");
  assert.equal(code(() => encryptField("x")), "KEY_MISSING");
  useKeys("no-es-una-clave");
  assert.equal(clinicalKeyStatus(), "invalid");
  assert.equal(code(() => encryptField("x")), "KEY_INVALID");
  useKeys(KEY_A, "mala");
  assert.equal(clinicalKeyStatus(), "invalid", "una clave anterior mal escrita también");
  assert.ok(/CLINICAL_DATA_KEY_PREVIOUS/.test((() => { try { encryptField("x"); } catch (e) { return (e as Error).message; } return ""; })()));
});

test("cifrar: el texto lleva la versión de la clave y no revela la clave ni el dato", () => {
  useKeys(KEY_A);
  const id = clinicalKeyId(Buffer.from(KEY_A, "base64"));
  const enc = encryptField("Alergia a penicilina — ñandú");
  assert.ok(enc.startsWith(`enc:v2:${id}:`));
  assert.ok(isEncrypted(enc));
  assert.ok(!enc.includes("penicilina"));
  assert.ok(!enc.includes(KEY_A) && !enc.includes(Buffer.from(KEY_A, "base64").toString("hex")));
  assert.equal(decryptField(enc), "Alergia a penicilina — ñandú");
  assert.equal(needsReencrypt(enc), false);
  assert.equal(decryptField("texto plano heredado"), "texto plano heredado");
  assert.equal(needsReencrypt("texto plano heredado"), false);
});

test("rotación: la clave anterior solo sirve para leer; reencryptField deja todo con la actual", () => {
  useKeys(KEY_A);
  const oldV2 = encryptField("dato antiguo");
  const oldV1 = legacyV1("dato v1", KEY_A);
  assert.equal(decryptField(oldV1), "dato v1", "v1 se sigue leyendo");

  useKeys(KEY_B, KEY_A);
  assert.equal(decryptField(oldV2), "dato antiguo");
  assert.equal(decryptField(oldV1), "dato v1");
  assert.equal(needsReencrypt(oldV2), true);
  assert.equal(needsReencrypt(oldV1), true);
  const fresh = encryptField("nuevo");
  assert.ok(fresh.startsWith(`enc:v2:${clinicalKeyId(Buffer.from(KEY_B, "base64"))}:`), "lo nuevo va con la clave actual");
  const rotated = reencryptField(oldV2);
  assert.equal(needsReencrypt(rotated), false);

  useKeys(KEY_B);
  assert.equal(decryptField(rotated), "dato antiguo");
  assert.equal(code(() => decryptField(oldV2)), "KEY_UNREADABLE", "sin la anterior, lo no rotado no se lee");
  assert.equal(code(() => decryptField(oldV1)), "KEY_UNREADABLE");
});

test("un valor alterado no se descifra", () => {
  useKeys(KEY_A);
  const enc = encryptField("secreto");
  const tampered = enc.slice(0, -2) + (enc.endsWith("A") ? "B" : "A") + enc.slice(-1);
  assert.throws(() => decryptField(tampered));
});

test("script de rotación: simulación no escribe; aplicar es idempotente y no pisa lo ilegible", async () => {
  useKeys(KEY_A);
  const rows = [
    { id: "a", value: encryptField("uno") },
    { id: "b", value: legacyV1("dos", KEY_A) },
    { id: "c", value: "texto plano" },
  ];
  useKeys(randomBytes(32).toString("base64"));
  rows.push({ id: "d", value: encryptField("de otra clave") });
  useKeys(KEY_B, KEY_A);
  const fresh = encryptField("ya nueva");
  rows.push({ id: "e", value: fresh });

  const writes: string[] = [];
  const table = {
    name: "Prueba.valor",
    page: async (cursor: string | null, take: number) =>
      rows.filter((r) => r.value.startsWith("enc:") && (!cursor || r.id > cursor)).slice(0, take).map((r) => ({ ...r })),
    update: async (id: string, previous: string, next: string) => {
      const row = rows.find((r) => r.id === id)!;
      if (row.value !== previous) return 0;
      row.value = next;
      writes.push(id);
      return 1;
    },
  };
  const before = rows.map((r) => r.value);

  const dry = await rotateClinicalKey({ apply: false, tables: [table], batch: 10 });
  assert.deepEqual(dry.totals, { scanned: 4, pending: 3, rotated: 0, unreadable: 1, skipped: 0 });
  assert.deepEqual(rows.map((r) => r.value), before, "la simulación no escribe");

  const run = await rotateClinicalKey({ apply: true, tables: [table], batch: 10 });
  assert.equal(run.totals.rotated, 2);
  assert.equal(run.totals.unreadable, 1);
  assert.deepEqual(run.unreadableIds, ["Prueba.valor#d"]);
  assert.equal(rows.find((r) => r.id === "d")!.value, before[3], "lo ilegible no se sobrescribe");
  assert.equal(rows.find((r) => r.id === "e")!.value, fresh, "lo que ya estaba con la clave actual no se toca");
  assert.equal(rows.find((r) => r.id === "c")!.value, "texto plano");

  useKeys(KEY_B);
  assert.equal(decryptField(rows.find((r) => r.id === "a")!.value), "uno");
  assert.equal(decryptField(rows.find((r) => r.id === "b")!.value), "dos");

  useKeys(KEY_B, KEY_A);
  const again = await rotateClinicalKey({ apply: true, tables: [table], batch: 10 });
  assert.equal(again.totals.rotated, 0, "idempotente");
  assert.deepEqual(writes, ["a", "b"]);
});

// ---------- Contra la base: registro de control ----------

let savedCanary: { id: string; keyVersion: string; ciphertext: string } | null = null;

before(async () => {
  savedCanary = await prisma.cryptoCanary.findUnique({ where: { id: "clinical" }, select: { id: true, keyVersion: true, ciphertext: true } });
});

after(async () => {
  // Deja el registro de control como estaba (la rama dev no tiene CLINICAL_DATA_KEY).
  await prisma.cryptoCanary.deleteMany({ where: { id: "clinical" } });
  if (savedCanary) await prisma.cryptoCanary.create({ data: savedCanary });
  useKeys(original.key, original.prev);
  await prisma.$disconnect();
});

test("base: sin clave, guardar una evolución responde KEY_MISSING (503) antes de escribir nada", async () => {
  useKeys(undefined);
  assert.equal(await clinicalCryptoStatus({ force: true }), "missing");
  const err = await ConsultationsService.saveDraft({
    clinicId: "seed_cm_clinic_centro",
    appointmentId: "no-existe",
    doctorId: "seed_cm_usr_doc_general",
    draft: { sections: { evolution: "texto clínico que no debe quedar en claro" } },
  } as never).catch((e) => e);
  assert.ok(err instanceof ClinicalKeyError);
  assert.equal(err.code, "KEY_MISSING");
  const plain = await prisma.observation.count({ where: { valueString: { contains: "texto clínico que no debe quedar en claro" } } });
  assert.equal(plain, 0);
});

test("base: una clave que no lee los datos ya cifrados queda como «no coincide» y bloquea el guardado", async () => {
  await prisma.cryptoCanary.deleteMany({ where: { id: "clinical" } });
  const encrypted = await prisma.observation.count({ where: { valueString: { startsWith: "enc:" } } });
  useKeys(KEY_A);
  const status = await clinicalCryptoStatus({ force: true });
  if (encrypted > 0) {
    // La rama dev tiene datos cifrados con otra clave: la clave de prueba no debe quedar «bendecida».
    assert.equal(status, "mismatch");
    assert.equal(await prisma.cryptoCanary.count({ where: { id: "clinical" } }), 0);
    assert.equal(code(() => encryptField("x")), "KEY_MISMATCH");
    await assert.rejects(ensureClinicalKeyReady(), (e: unknown) => e instanceof ClinicalKeyError && e.code === "KEY_MISMATCH");
  } else {
    assert.equal(status, "ok");
    assert.equal(await prisma.cryptoCanary.count({ where: { id: "clinical" } }), 1);
  }
});

test("base: registro de control — ok con la clave actual, «rotating» con la anterior y «mismatch» sin ella", async () => {
  useKeys(KEY_A);
  await prisma.cryptoCanary.upsert({
    where: { id: "clinical" },
    create: { id: "clinical", keyVersion: "prueba", ciphertext: encryptField("zensya-canary-v1") },
    update: { keyVersion: "prueba", ciphertext: encryptField("zensya-canary-v1") },
  });
  assert.equal(await clinicalCryptoStatus({ force: true }), "ok");
  await ensureClinicalKeyReady();
  assert.ok(encryptField("se puede guardar").startsWith("enc:v2:"));

  useKeys(KEY_B, KEY_A);
  assert.equal(await clinicalCryptoStatus({ force: true }), "rotating");
  await ensureClinicalKeyReady();

  useKeys(KEY_B);
  assert.equal(await clinicalCryptoStatus({ force: true }), "mismatch");
  assert.equal(code(() => encryptField("x")), "KEY_MISMATCH");
});

// ---------- HTTP ----------

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
async function needServer(t: { skip: (msg: string) => void }) {
  const up = await fetch(`${BASE}/api/auth/me`, { signal: AbortSignal.timeout(3000) }).then(
    (r) => r.status > 0,
    () => false,
  );
  if (!up) t.skip(`sin servidor en ${BASE}`);
  return up;
}
async function login(email: string, ip: string) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email, password: "Test1234!" }),
  });
  let cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ clinicId: "seed_cm_clinic_centro" }),
  });
  cookie = [cookie, ...sel.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  return cookie;
}

test("HTTP: el chequeo de salud es solo para Administración y no revela nada de la clave", async (t) => {
  if (!(await needServer(t))) return;
  assert.equal((await fetch(`${BASE}/api/health/clinical-crypto`)).status, 401);
  const secretary = await login("secretaria.centro.seed@medigest.test", "203.0.113.70");
  assert.equal((await fetch(`${BASE}/api/health/clinical-crypto`, { headers: { cookie: secretary } })).status, 403);
  const admin = await login("admin.sede.test@medigest.test", "203.0.113.71");
  const r = await fetch(`${BASE}/api/health/clinical-crypto`, { headers: { cookie: admin } });
  const body = await r.json();
  // El servidor de prueba no tiene CLINICAL_DATA_KEY: responde 503 «missing» con el aviso.
  assert.ok([200, 503].includes(r.status));
  assert.ok(["ok", "rotating", "mismatch", "missing", "invalid"].includes(body.status));
  assert.equal(r.status === 200, body.ok);
  assert.ok(typeof body.message === "string" && body.message.length > 10);
  assert.deepEqual(Object.keys(body).sort(), ["checkedAt", "message", "ok", "previousKeys", "status"]);
});

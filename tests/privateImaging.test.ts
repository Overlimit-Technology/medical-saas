// PA14 · Imagenología privada. Unitarias + contra la base + HTTP si hay servidor en BASE_URL
// (el servidor de prueba debe correr con IMAGING_STORAGE=local para no subir nada a Cloudinary).
import assert from "node:assert/strict";
import { after, test } from "node:test";

process.env.IMAGING_STORAGE = "local";
process.env.CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "zz-cloud-de-prueba";
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME;

import {
  HEIC_MESSAGE,
  MAX_IMAGING_BYTES,
  detectImagingType,
  imagingFolder,
  storageKeyBelongsTo,
  validateImagingFile,
} from "../src/server/imaging/fileSignature";
import { deleteImagingFile, getImagingFile, putImagingFile } from "../src/server/imaging/imagingStorage";
import { parseLegacyCloudinaryUrl } from "../src/lib/cloudinary";
import { migrateImagingToPrivate } from "../scripts/migrate-imaging-private";
import { hashPassword } from "../src/lib/password";
import { hashLoginEmail } from "../src/server/auth/loginRateLimit";
import { prisma } from "../src/lib/prisma";

const CENTRO = "seed_cm_clinic_centro";
const stamp = Date.now();
const PASSWORD = "Clave-Imagen-2026!";

// Archivos mínimos con su firma real.
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201e221bc330000000049454e44ae426082",
  "hex",
);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(14)]);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(12)]);
const TEXTO = Buffer.from("<html><script>alert(1)</script></html>");

// ---------- Unitarias ----------

test("la firma de bytes manda, no la extensión ni el tipo que dice el navegador", () => {
  assert.equal(detectImagingType(PNG)?.mime, "image/png");
  assert.equal(detectImagingType(JPG)?.mime, "image/jpeg");
  assert.equal(detectImagingType(WEBP)?.mime, "image/webp");
  assert.equal(detectImagingType(PDF)?.mime, "application/pdf");
  assert.equal(detectImagingType(TEXTO), null);

  const heic = validateImagingFile(HEIC);
  assert.equal(heic.ok, false);
  assert.equal(!heic.ok && heic.status, 415);
  assert.equal(!heic.ok && heic.error, HEIC_MESSAGE);

  const html = validateImagingFile(TEXTO);
  assert.equal(!html.ok && html.status, 415);
  assert.equal(!validateImagingFile(Buffer.alloc(0)).ok && (validateImagingFile(Buffer.alloc(0)) as { status: number }).status, 400);

  const big = Buffer.alloc(MAX_IMAGING_BYTES + 1);
  PNG.copy(big);
  const tooBig = validateImagingFile(big);
  assert.equal(!tooBig.ok && tooBig.status, 413);
});

test("la carpeta privada es de la sede y el paciente, y no acepta rutas raras", () => {
  assert.equal(imagingFolder("c1", "p_2"), "clinics/c1/patients/p_2");
  assert.throws(() => imagingFolder("../c1", "p"));
  assert.throws(() => imagingFolder("c1", "p/../../x"));
  assert.equal(storageKeyBelongsTo("clinics/c1/patients/p1/abc123", "c1", "p1"), true);
  assert.equal(storageKeyBelongsTo("clinics/c1/patients/p1/abc123", "c2", "p1"), false, "otra sede");
  assert.equal(storageKeyBelongsTo("clinics/c1/patients/p10/abc", "c1", "p1"), false, "otro paciente con prefijo parecido");
  assert.equal(storageKeyBelongsTo("clinics/c1/patients/p1/../p2/abc", "c1", "p1"), false);
});

test("las URLs heredadas solo se aceptan si son de la cuenta de Cloudinary configurada", () => {
  const own = parseLegacyCloudinaryUrl(`https://res.cloudinary.com/${CLOUD}/image/upload/v1712345678/medigest/imaging/u1/abc.png`);
  assert.deepEqual(own, { publicId: "medigest/imaging/u1/abc", resourceType: "image", format: "png" });
  assert.equal(parseLegacyCloudinaryUrl(`https://res.cloudinary.com/otra-cuenta/image/upload/v1/x.png`), null);
  assert.equal(parseLegacyCloudinaryUrl(`http://res.cloudinary.com/${CLOUD}/image/upload/v1/x.png`), null);
  assert.equal(parseLegacyCloudinaryUrl(`https://evil.example/${CLOUD}/image/upload/v1/x.png`), null);
  assert.equal(parseLegacyCloudinaryUrl("no es una url"), null);
});

test("almacenamiento local: guarda, lee y borra fuera de public/", async () => {
  const stored = await putImagingFile({ buffer: PNG, type: { mime: "image/png", ext: "png" }, clinicId: "zzc", patientId: "zzp" });
  assert.match(stored.storageKey, /^clinics\/zzc\/patients\/zzp\/[a-f0-9]{32}$/);
  assert.equal(stored.storageProvider, "local");
  assert.equal(stored.sizeBytes, PNG.length);
  assert.deepEqual(await getImagingFile(stored), PNG);
  await deleteImagingFile(stored);
  await assert.rejects(getImagingFile(stored));
  await assert.rejects(getImagingFile({ ...stored, storageKey: "clinics/zzc/patients/zzp/../../../../etc" }));
});

// ---------- Base de datos ----------

const createdUsers: string[] = [];
const createdImaging: string[] = [];

async function centroPatient() {
  const p = await prisma.patient.findFirst({ where: { clinicId: CENTRO }, select: { id: true } });
  assert.ok(p, "la semilla tiene pacientes en la sede Centro");
  return p.id;
}

async function legacyRow(patientId: string, imageUrl: string) {
  const row = await prisma.patientImaging.create({
    data: { clinicId: CENTRO, patientId, studyName: `zz imagen ${stamp}`, doctorName: "Prueba", status: "completado", imageUrl },
  });
  createdImaging.push(row.id);
  return row;
}

test("migración: simula sin tocar nada, migra verificando, borra la copia pública y es idempotente", async () => {
  const patientId = await centroPatient();
  const good = await legacyRow(patientId, `https://res.cloudinary.com/${CLOUD}/image/upload/v1/medigest/imaging/zz/${stamp}.png`);
  const bad = await legacyRow(patientId, `https://res.cloudinary.com/${CLOUD}/image/upload/v1/medigest/imaging/zz/${stamp}-malo.png`);
  const foreign = await legacyRow(patientId, `https://otro-sitio.example/${stamp}.png`);
  const onlyIds = [good.id, bad.id, foreign.id];
  const deleted: string[] = [];
  const deps = {
    download: async (url: string) => (url.endsWith("-malo.png") ? TEXTO : PNG),
    deletePublic: async (url: string) => {
      deleted.push(url);
    },
  };

  const dry = await migrateImagingToPrivate({ apply: false, onlyIds, deps });
  assert.equal(dry.counts.would_migrate, 1);
  assert.equal(dry.counts.invalid_file, 1);
  assert.equal(dry.counts.skipped_foreign_url, 1);
  assert.equal((await prisma.patientImaging.findUnique({ where: { id: good.id } }))?.storageKey, null, "la simulación no escribe");

  const run = await migrateImagingToPrivate({ apply: true, deletePublic: true, onlyIds, deps });
  assert.equal(run.counts.migrated_public_deleted, 1);
  assert.deepEqual(deleted, [good.imageUrl]);
  const after1 = await prisma.patientImaging.findUnique({ where: { id: good.id } });
  assert.equal(after1?.imageUrl, null);
  assert.ok(after1?.storageKey && storageKeyBelongsTo(after1.storageKey, CENTRO, patientId));
  assert.equal(after1?.mimeType, "image/png");
  assert.deepEqual(await getImagingFile({ storageKey: after1!.storageKey!, storageProvider: after1!.storageProvider!, mimeType: "image/png" }), PNG);
  assert.equal((await prisma.patientImaging.findUnique({ where: { id: bad.id } }))?.imageUrl, bad.imageUrl, "lo inválido no se toca");

  const again = await migrateImagingToPrivate({ apply: true, deletePublic: true, onlyIds, deps });
  assert.equal(again.counts.migrated_public_deleted + again.counts.migrated, 0, "lo migrado no se vuelve a migrar");
  await deleteImagingFile({ storageKey: after1!.storageKey!, storageProvider: "local", mimeType: "image/png" });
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

async function tempUser(prefix: string, role: "ADMIN" | "SECRETARY" | "DOCTOR", permissions: string[]) {
  const email = `zz.${prefix}.${stamp}@medigest.test`;
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(PASSWORD),
      role,
      status: "ACTIVE",
      permissions: permissions as never,
      clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
    },
  });
  createdUsers.push(user.id);
  return user;
}

async function login(email: string, ip: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `login ${email}`);
  const jar = new Map(res.headers.getSetCookie().map((c) => c.split(";")[0].split("=") as [string, string]));
  // Sede activa (sin ella las rutas de la sede responden 403).
  const sel = await fetch(`${BASE}/api/clinics/select`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, cookie: Array.from(jar, ([k, v]) => `${k}=${v}`).join("; ") },
    body: JSON.stringify({ clinicId: CENTRO }),
  });
  assert.equal(sel.status, 200, "seleccionar sede");
  for (const c of sel.headers.getSetCookie()) {
    const [k, ...v] = c.split(";")[0].split("=");
    jar.set(k, v.join("="));
  }
  return { cookie: Array.from(jar, ([k, v]) => `${k}=${v}`).join("; "), ip };
}

type Who = { cookie: string; ip: string };
const get = (who: Who, path: string) => fetch(`${BASE}${path}`, { headers: { cookie: who.cookie, "x-forwarded-for": who.ip } });
const postJson = (who: Who, path: string, body: unknown) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { cookie: who.cookie, "x-forwarded-for": who.ip, "content-type": "application/json" }, body: JSON.stringify(body) });
function upload(who: Who, patientId: string, bytes: Buffer, name: string, type: string) {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
  fd.append("patientId", patientId);
  return fetch(`${BASE}/api/imaging/upload`, { method: "POST", headers: { cookie: who.cookie, "x-forwarded-for": who.ip }, body: fd });
}

test("HTTP: subir valida sede, firma y tamaño; el archivo solo se lee por la ruta autenticada y queda auditado", async (t) => {
  if (!(await needServer(t))) return;
  const patientId = await centroPatient();
  const other = await prisma.patient.findFirst({ where: { clinicId: { not: CENTRO } }, select: { id: true } });
  const admin = await login((await tempUser("img.admin", "ADMIN", [])).email, "203.0.113.70");

  // Paciente de otra sede: 404 (no se revela que existe).
  if (other) assert.equal((await upload(admin, other.id, PNG, "x.png", "image/png")).status, 404);
  // Firma: HEIC con instrucciones, HTML disfrazado de imagen rechazado.
  const heic = await upload(admin, patientId, HEIC, "foto.heic", "image/heic");
  assert.equal(heic.status, 415);
  assert.match((await heic.json()).error, /HEIC/);
  assert.equal((await upload(admin, patientId, TEXTO, "falsa.png", "image/png")).status, 415);

  const up = await upload(admin, patientId, PNG, "radiografia.png", "image/png");
  assert.equal(up.status, 201);
  const { file } = await up.json();
  assert.ok(storageKeyBelongsTo(file.storageKey, CENTRO, patientId));
  assert.equal(file.mimeType, "image/png");
  assert.equal(JSON.stringify(file).includes("http"), false, "no devuelve ninguna URL");

  // El registro no acepta un archivo de otro paciente.
  const forged = await postJson(admin, `/api/patients/${patientId}/imaging`, {
    studyName: "zz falsificado",
    doctorName: "Prueba",
    file: { ...file, storageKey: `clinics/${CENTRO}/patients/otro_paciente/abc` },
  });
  assert.equal(forged.status, 400);

  const created = await postJson(admin, `/api/patients/${patientId}/imaging`, { studyName: `zz estudio ${stamp}`, doctorName: "Prueba", status: "completado", file });
  assert.equal(created.status, 201);
  const imagingId = (await created.json()).item.id as string;
  createdImaging.push(imagingId);

  const list = await (await get(admin, `/api/patients/${patientId}/imaging`)).json();
  const item = list.items.find((i: { id: string }) => i.id === imagingId);
  assert.equal(item.imageUrl, `/api/patients/${patientId}/imaging/${imagingId}/file`);
  assert.equal(item.storageKey, undefined, "la clave interna no sale al navegador");

  const before = new Date();
  const res = await get(admin, item.imageUrl);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  const audit = await prisma.auditLog.findFirst({
    where: { actorId: createdUsers[createdUsers.length - 1], action: "record_viewed", entityId: patientId, occurredAt: { gte: before }, detail: { contains: `imaging=${imagingId}` } },
  });
  assert.ok(audit, "la lectura del archivo queda en el registro de accesos clínicos");

  // El mismo estudio pedido bajo otro paciente: 404.
  const otherCentro = await prisma.patient.findFirst({ where: { clinicId: CENTRO, id: { not: patientId } }, select: { id: true } });
  if (otherCentro) assert.equal((await get(admin, `/api/patients/${otherCentro.id}/imaging/${imagingId}/file`)).status, 404);

  // Secretaria con Pacientes, sin permiso clínico: ve la lista, no la imagen.
  const sec = await login((await tempUser("img.sec", "SECRETARY", ["PATIENTS"])).email, "203.0.113.71");
  const secList = await (await get(sec, `/api/patients/${patientId}/imaging`)).json();
  assert.equal(secList.restricted, true);
  assert.equal(secList.items.find((i: { id: string }) => i.id === imagingId).imageUrl, null);
  assert.equal((await get(sec, `/api/patients/${patientId}/imaging/${imagingId}/file`)).status, 403);

  // Sin sesión: 401.
  assert.equal((await fetch(`${BASE}/api/patients/${patientId}/imaging/${imagingId}/file`)).status, 401);
});

after(async () => {
  const rows = await prisma.patientImaging.findMany({ where: { id: { in: createdImaging } }, select: { storageKey: true, storageProvider: true, mimeType: true } });
  for (const r of rows) {
    if (r.storageKey && r.storageProvider === "local") await deleteImagingFile({ storageKey: r.storageKey, storageProvider: "local", mimeType: r.mimeType ?? "" }).catch(() => undefined);
  }
  await prisma.patientImaging.deleteMany({ where: { id: { in: createdImaging } } });
  const users = await prisma.user.findMany({ where: { id: { in: createdUsers } }, select: { email: true } });
  await prisma.loginAttempt.deleteMany({ where: { emailHash: { in: users.map((u) => hashLoginEmail(u.email)) } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: createdUsers } }, { entityId: { in: createdUsers } }] } });
  await prisma.user.deleteMany({ where: { id: { in: createdUsers } } });
  await prisma.$disconnect();
});

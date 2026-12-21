// PS04: almacenamiento por plan. Las pruebas unitarias no tocan la base. Las de integración crean una sede de
// prueba propia (se borra con todo lo suyo al final) y se saltan si la base no responde.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { DEFAULT_LIMIT_BYTES, alertLevelFor, fits, formatBytes, limitForClinic } from "../src/lib/storage/storageLimits";
import { StorageFullError, StorageService } from "../src/server/storage/StorageService";

const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const GB = 1024 ** 3;
let clinicId: string | null = null;
let dbOk = false;

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const c = await prisma.clinic.create({ data: { name: `Espacio prueba ${Date.now()}`, city: "Prueba", storageLimitBytes: BigInt(1000) } });
  clinicId = c.id;
});

after(async () => {
  if (clinicId) {
    await prisma.internalAlert.deleteMany({ where: { clinicId } }).catch(() => undefined);
    await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("tope por plan o por ajuste propio, niveles y formato", () => {
  assert.equal(limitForClinic({ planName: "Basic" }), 10 * GB);
  assert.equal(limitForClinic({ planName: "Plan Pro" }), 100 * GB);
  assert.equal(limitForClinic({ planName: "Enterprise anual" }), 1024 * GB);
  assert.equal(limitForClinic({ planName: "Promo" }), DEFAULT_LIMIT_BYTES, "«Promo» no es «Pro»");
  assert.equal(limitForClinic({ planName: null }), DEFAULT_LIMIT_BYTES);
  assert.equal(limitForClinic({ planName: "Pro", storageLimitBytes: BigInt(5 * GB) }), 5 * GB, "el ajuste propio manda");
  assert.equal(limitForClinic({ planName: "Pro", storageLimitBytes: 0 }), 100 * GB, "un ajuste en 0 no deja la sede sin espacio");
  assert.equal(alertLevelFor(79, 100), 0);
  assert.equal(alertLevelFor(80, 100), 80);
  assert.equal(alertLevelFor(95, 100), 95);
  assert.equal(alertLevelFor(100, 100), 100);
  assert.equal(alertLevelFor(1, 0), 100);
  assert.ok(fits(90, 10, 100));
  assert.ok(!fits(91, 10, 100));
  assert.equal(formatBytes(0), "0 MB");
  assert.equal(formatBytes(1536 * 1024 * 1024), "1,5 GB");
});

test("reserva, confirma y libera; sobre el tope responde 507 STORAGE_FULL", async (t) => {
  if (!dbOk || !clinicId) return t.skip("base no disponible");
  const a = await StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 600 });
  // La reserva cuenta aunque todavía no se confirme.
  assert.equal((await StorageService.usage(clinicId)).usedBytes, 600);
  await assert.rejects(StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 500 }), (e) => e instanceof StorageFullError && e.code === "STORAGE_FULL" && e.status === 507);
  // Una subida fallida libera su reserva.
  await StorageService.release(a);
  assert.equal((await StorageService.usage(clinicId)).usedBytes, 0);
  const b = await StorageService.reserve({ clinicId, category: "DOCUMENT", sizeBytes: 300 });
  await StorageService.commit(b, { storageKey: `k-${b}`, storageProvider: "local", mimeType: "application/pdf" });
  const u = await StorageService.usage(clinicId);
  assert.equal(u.usedBytes, 300);
  assert.equal(u.byCategory.find((c) => c.category === "DOCUMENT")?.count, 1);
  // Borrar el archivo del almacenamiento lo descuenta.
  await StorageService.markDeleted(clinicId, `k-${b}`);
  assert.equal((await StorageService.usage(clinicId)).usedBytes, 0);
});

test("F-078: logo y firma reemplazan al anterior, no se bloquean y se liberan al quitarlos", async (t) => {
  if (!dbOk || !clinicId) return t.skip("base no disponible");
  const owner = `owner-${Date.now()}`;
  await StorageService.recordReplacement({ clinicId, category: "MEDIA", ownerType: "ClinicLogo", ownerId: owner, sizeBytes: 200, storageKey: "logo-a", mimeType: "image/png" });
  // Reemplazar: el anterior deja de contar y cuenta el nuevo con su peso.
  await StorageService.recordReplacement({ clinicId, category: "MEDIA", ownerType: "ClinicLogo", ownerId: owner, sizeBytes: 250, storageKey: "logo-a", mimeType: "image/png" });
  let u = await StorageService.usage(clinicId);
  assert.equal(u.usedBytes, 250);
  assert.equal(u.byCategory.find((c) => c.category === "MEDIA")?.count, 1);
  // Aunque pase el tope (1.000), cambiar el logo no queda trabado; las subidas nuevas sí se bloquean.
  await StorageService.recordReplacement({ clinicId, category: "MEDIA", ownerType: "ClinicLogo", ownerId: owner, sizeBytes: 1200, storageKey: "logo-a", mimeType: "image/png" });
  assert.equal((await StorageService.usage(clinicId)).usedBytes, 1200);
  await assert.rejects(StorageService.reserve({ clinicId, category: "MEDIA", sizeBytes: 10 }), (e) => e instanceof StorageFullError);
  // Quitarlo libera el espacio.
  await StorageService.releaseOwned({ clinicId, ownerType: "ClinicLogo", ownerId: owner });
  u = await StorageService.usage(clinicId);
  assert.equal(u.usedBytes, 0);
});

test("dos subidas simultáneas que juntas pasan el tope: entra una", async (t) => {
  if (!dbOk || !clinicId) return t.skip("base no disponible");
  const results = await Promise.allSettled([
    StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 700 }),
    StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 700 }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && r.reason instanceof StorageFullError).length, 1);
  await prisma.storedFile.deleteMany({ where: { clinicId } });
});

test("una reserva vencida deja de contar", async (t) => {
  if (!dbOk || !clinicId) return t.skip("base no disponible");
  const id = await StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 900 });
  await prisma.storedFile.update({ where: { id }, data: { reservedUntil: new Date(Date.now() - 1000) } });
  assert.equal((await StorageService.usage(clinicId)).usedBytes, 0);
  await StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 900 });
  await prisma.storedFile.deleteMany({ where: { clinicId } });
});

test("avisa a administración al 80 %, al 95 % y lleno, una vez por nivel", async (t) => {
  if (!dbOk || !clinicId) return t.skip("base no disponible");
  const actor = { userId: ACTOR, role: "ADMIN" };
  const put = async (n: number) => {
    const id = await StorageService.reserve({ clinicId: clinicId!, category: "IMAGING", sizeBytes: n });
    await StorageService.commit(id, { storageKey: `a-${id}`, storageProvider: "local", mimeType: "image/png" }, actor);
  };
  await put(500);
  assert.equal(await prisma.internalAlert.count({ where: { clinicId } }), 0);
  await put(310); // 81 %
  await put(10); // 82 %: mismo nivel, no repite
  assert.equal(await prisma.internalAlert.count({ where: { clinicId } }), 1);
  await put(140); // 96 %
  await put(40); // 100 %
  const alerts = await prisma.internalAlert.findMany({ where: { clinicId }, orderBy: { createdAt: "asc" }, select: { title: true } });
  assert.deepEqual(alerts.map((a) => a.title), ["La sede usó el 80 % de su espacio", "La sede usó el 95 % de su espacio", "Se llenó el espacio de la sede"]);
  await assert.rejects(StorageService.reserve({ clinicId, category: "IMAGING", sizeBytes: 1 }), StorageFullError);
  // Al liberar espacio el nivel baja sin avisar.
  await prisma.storedFile.updateMany({ where: { clinicId }, data: { status: "DELETED" } });
  await StorageService.checkAlerts(clinicId, actor);
  assert.equal((await prisma.clinic.findUnique({ where: { id: clinicId }, select: { storageAlertLevel: true } }))?.storageAlertLevel, 0);
  assert.equal(await prisma.internalAlert.count({ where: { clinicId } }), 3);
});

test("HTTP: el uso del espacio y la subida requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/storage/usage`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `status ${res.status}`);
  const up = await fetch(`${BASE_URL}/api/imaging/upload`, { method: "POST", redirect: "manual" }).catch(() => null);
  if (up) assert.ok([401, 403].includes(up.status), `upload ${up.status}`);
});

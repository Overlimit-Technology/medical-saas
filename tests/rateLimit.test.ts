// P1 #8: límite de solicitudes compartido (Postgres) con respaldo en memoria.
// - Unitarias: ventana fija, clave con HMAC y contador en memoria.
// - Contra la base (si responde): conteo atómico con solicitudes en paralelo y ventanas separadas.
//   Sin base (CI con DATABASE_URL de mentira) se prueba que cae a memoria en vez de fallar.
// Ejecutar: npm run test:rate-limit
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { hashRateLimitKey, isRateLimitedShared, memoryRateLimited, rateLimitWindowStart } from "../src/server/rateLimit/sharedRateLimit";
import { prisma } from "../src/lib/prisma";

let dbUp = false;
const prefix = `test-rl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

before(async () => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "RateLimitHit" LIMIT 1`;
    dbUp = true;
  } catch {
    dbUp = false;
  }
});

after(async () => {
  if (dbUp) await prisma.$executeRaw`DELETE FROM "RateLimitHit" WHERE "expiresAt" < ${new Date(Date.now() + 365 * 86_400_000)} AND "windowStart" > ${new Date(0)} AND "key" = ANY(${[0, 1, 2].map((i) => hashRateLimitKey(`${prefix}:${i}`))})`.catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
});

test("rateLimitWindowStart: redondea hacia abajo al inicio de la ventana", () => {
  assert.equal(rateLimitWindowStart(125_000, 60_000), 120_000);
  assert.equal(rateLimitWindowStart(120_000, 60_000), 120_000);
  assert.equal(rateLimitWindowStart(119_999, 60_000), 60_000);
});

test("hashRateLimitKey: estable, sin la IP en claro y distinta por acción", () => {
  const a = hashRateLimitKey("book:203.0.113.7");
  assert.equal(a, hashRateLimitKey("book:203.0.113.7"));
  assert.ok(!a.includes("203"));
  assert.notEqual(a, hashRateLimitKey("read:203.0.113.7"));
  assert.equal(a.length, 40);
});

test("memoryRateLimited: deja pasar hasta el máximo y se libera al salir de la ventana", () => {
  const key = `${prefix}:mem`;
  for (let i = 0; i < 3; i++) assert.equal(memoryRateLimited(key, 1000, 3, 10_000 + i), false);
  assert.equal(memoryRateLimited(key, 1000, 3, 10_010), true);
  assert.equal(memoryRateLimited(key, 1000, 3, 11_100), false);
});

test("isRateLimitedShared: 20 solicitudes en paralelo con máximo 5 dejan pasar exactamente 5", async () => {
  const now = Date.now();
  const results = await Promise.all(Array.from({ length: 20 }, () => isRateLimitedShared(`${prefix}:0`, 60_000, 5, now)));
  // Con base: conteo atómico en Postgres. Sin base: el respaldo en memoria da el mismo resultado.
  assert.equal(results.filter((limited) => !limited).length, 5);
});

test("isRateLimitedShared: la ventana siguiente parte de cero y las claves no se mezclan", async () => {
  const windowMs = 60_000;
  const start = rateLimitWindowStart(Date.now(), windowMs);
  for (let i = 0; i < 2; i++) assert.equal(await isRateLimitedShared(`${prefix}:1`, windowMs, 2, start + 10), false);
  assert.equal(await isRateLimitedShared(`${prefix}:1`, windowMs, 2, start + 20), true);
  assert.equal(await isRateLimitedShared(`${prefix}:2`, windowMs, 2, start + 30), false, "otra clave tiene su propio contador");
  assert.equal(await isRateLimitedShared(`${prefix}:1`, windowMs, 2, start + 2 * windowMs + 5), false, "ventana nueva");
});

test("isRateLimitedShared: con base, el contador queda en Postgres con la clave en HMAC", async (t) => {
  if (!dbUp) return t.skip("sin base de datos");
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`SELECT "count" FROM "RateLimitHit" WHERE "key" = ${hashRateLimitKey(`${prefix}:0`)}`;
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].count), 20);
});

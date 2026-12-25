// Avisos a su hora: qué toca revisar, sin repetir a nadie y sin llenar el registro. Corre contra la base local.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { dueJobs, noticesEnabled, runDueJobs } from "../src/server/cron/frequentJobs";
import { runJob } from "../src/server/cron/JobRunner";

const NOW = new Date("2026-12-24T15:00:00Z");
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);
const free = new Date(0);
const NAME = "prueba-avisos";

after(async () => {
  await prisma.jobRun.deleteMany({ where: { name: { startsWith: NAME } } });
  await prisma.jobLock.deleteMany({ where: { name: { startsWith: NAME } } });
  await prisma.$disconnect();
});

test("toca lo que lleva más de 4 minutos sin revisarse, primero lo más atrasado", () => {
  const jobs = [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }];
  const locks = [
    { name: "a", updatedAt: minutesAgo(6), lockedUntil: free },
    { name: "b", updatedAt: minutesAgo(2), lockedUntil: free }, // recién revisado
    { name: "c", updatedAt: minutesAgo(30), lockedUntil: free },
    // d nunca ha corrido
  ];
  assert.deepEqual(dueJobs(jobs, locks, NOW).map((j) => j.name), ["d", "c", "a"]);
  // Otra revisión lo está haciendo ahora mismo.
  assert.deepEqual(dueJobs([{ name: "a" }], [{ name: "a", updatedAt: minutesAgo(6), lockedUntil: new Date(NOW.getTime() + 60_000) }], NOW), []);
});

test("una copia de prueba nunca manda avisos por usarse", () => {
  assert.equal(noticesEnabled({ VERCEL_ENV: "production" }), true);
  assert.equal(noticesEnabled({ VERCEL_ENV: "preview" }), false);
  assert.equal(noticesEnabled({}), false);
  assert.equal(noticesEnabled({ AVISOS_AL_USARSE: "1" }), true);
});

test("dos personas con la app abierta a la vez: cada proceso corre una sola vez", async () => {
  let ran = 0;
  const jobs = [{ name: `${NAME}-vez`, run: async () => { ran += 1; return { processed: 1 }; } }];
  await Promise.all([runDueJobs({ jobs }), runDueJobs({ jobs })]);
  await runDueJobs({ jobs });
  assert.equal(ran, 1, "la segunda y la tercera encuentran que ya se revisó");
});

test("se corta al llegar a su tiempo y lo que falta queda para la próxima", async () => {
  const order: string[] = [];
  const job = (n: string) => ({ name: `${NAME}-${n}`, run: async () => { order.push(n); await new Promise((r) => setTimeout(r, 60)); return { processed: 0 }; } });
  const jobs = [job("uno"), job("dos")];
  await runDueJobs({ jobs, budgetMs: 30 });
  assert.deepEqual(order, ["uno"]);
  await runDueJobs({ jobs, budgetMs: 1_000 });
  assert.deepEqual(order, ["uno", "dos"]);
});

test("sin novedades no suma filas; lo que hizo y los errores sí quedan", async () => {
  const name = `${NAME}-registro`;
  const rows = () => prisma.jobRun.findMany({ where: { name }, orderBy: { startedAt: "asc" }, select: { status: true, processed: true } });
  await runJob(name, async () => ({ processed: 0 }), { quiet: true });
  await runJob(name, async () => ({ processed: 0 }), { quiet: true });
  assert.equal((await rows()).length, 1);
  await runJob(name, async () => ({ processed: 3 }), { quiet: true });
  await runJob(name, async () => ({ processed: 1, failed: 1 }), { quiet: true });
  const failed = await runJob(name, async () => { throw new Error("se cayó"); }, { quiet: true });
  assert.equal(failed.status, "FAILED");
  assert.deepEqual((await rows()).map((r) => r.status), ["OK", "OK", "PARTIAL", "FAILED"]);
});

test("un proceso que no está listo no corre ni deja error", async () => {
  let ran = false;
  const done = await runDueJobs({ jobs: [{ name: `${NAME}-listo`, ready: () => false, run: async () => { ran = true; return { processed: 0 }; } }] });
  assert.deepEqual([ran, done], [false, []]);
});

import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { reportError } from "@/server/monitoring/errorMonitor";
import type { Prisma } from "@prisma/client";

/**
 * Ejecución registrada y exclusiva de un proceso programado (Fase 0.2).
 *
 * - Candado por nombre en `JobLock` (arriendo con vencimiento): si otra instancia ya lo tiene, la corrida
 *   queda como SKIPPED y no hace nada. Se usa una fila con vencimiento y no `pg_advisory_lock` porque el
 *   pool de Prisma no garantiza que el candado y su liberación usen la misma conexión (D-188).
 * - Cada corrida queda en `JobRun` con inicio, fin, procesados, fallidos y el primer error (sin datos personales).
 */
export type JobOutcome = {
  processed: number;
  failed?: number;
  /** Resumen sin datos personales (cantidades, ventanas, nombres de pasos). */
  detail?: Record<string, unknown>;
};

export type JobResult<T extends JobOutcome> =
  | { status: "SKIPPED"; runId: string }
  | { status: "OK" | "PARTIAL"; runId: string; result: T }
  | { status: "FAILED"; runId: string; error: string };

const DEFAULT_LOCK_MS = 10 * 60_000;

export async function acquireJobLock(name: string, holder: string, ttlMs = DEFAULT_LOCK_MS): Promise<boolean> {
  // Toma la fila si no existe o si el arriendo anterior venció. Una sola sentencia: es atómica.
  // El vencimiento usa el reloj de la base (NOW()) para no depender del reloj de cada instancia.
  const ms = Math.max(1, Math.round(ttlMs));
  const rows = await prisma.$executeRaw`
    INSERT INTO "JobLock" ("name", "holder", "lockedUntil", "updatedAt")
    VALUES (${name}, ${holder}, NOW() + (${ms}::int * INTERVAL '1 millisecond'), NOW())
    ON CONFLICT ("name") DO UPDATE
      SET "holder" = EXCLUDED."holder", "lockedUntil" = EXCLUDED."lockedUntil", "updatedAt" = NOW()
      WHERE "JobLock"."lockedUntil" < NOW()`;
  return rows > 0;
}

export async function releaseJobLock(name: string, holder: string): Promise<void> {
  await prisma.jobLock.updateMany({ where: { name, holder }, data: { lockedUntil: new Date(0) } });
}

/** Mensaje de error corto y sin datos: solo el tipo y las primeras palabras. */
export function safeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[correo]")
    .replace(/\+?\d[\d\s.-]{7,}\d/g, "[número]")
    .slice(0, 300);
}

export async function runJob<T extends JobOutcome>(
  name: string,
  fn: () => Promise<T>,
  options: { lockMs?: number; /** Si no hubo nada que hacer, no suma una fila: actualiza la de la última hora. */ quiet?: boolean } = {},
): Promise<JobResult<T>> {
  if (options.quiet) return runQuietly(name, fn, options.lockMs);
  const holder = randomUUID();
  const run = await prisma.jobRun.create({ data: { name } });
  const gotLock = await acquireJobLock(name, holder, options.lockMs);
  if (!gotLock) {
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "SKIPPED", finishedAt: new Date(), error: "Otra ejecución estaba en curso." },
    });
    return { status: "SKIPPED", runId: run.id };
  }
  try {
    const result = await fn();
    const failed = result.failed ?? 0;
    const status = failed > 0 ? "PARTIAL" : "OK";
    await prisma.jobRun.update({
      where: { id: run.id },
      data: {
        status,
        finishedAt: new Date(),
        processed: result.processed,
        failed,
        detail: (result.detail ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
    return { status, runId: run.id, result };
  } catch (err) {
    const error = safeErrorMessage(err);
    await reportError(err, { source: "cron", route: name });
    await prisma.jobRun
      .update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), error } })
      .catch(() => undefined);
    return { status: "FAILED", runId: run.id, error };
  } finally {
    await releaseJobLock(name, holder).catch(() => undefined);
  }
}

const QUIET_ROW_MS = 60 * 60_000;

/** Para lo que se revisa cada pocos minutos: deja constancia de lo que hizo y de los errores, sin llenar el registro. */
async function runQuietly<T extends JobOutcome>(name: string, fn: () => Promise<T>, lockMs?: number): Promise<JobResult<T>> {
  const holder = randomUUID();
  if (!(await acquireJobLock(name, holder, lockMs))) return { status: "SKIPPED", runId: "" };
  const startedAt = new Date();
  try {
    const result = await fn();
    const failed = result.failed ?? 0;
    const status = failed > 0 ? "PARTIAL" : "OK";
    const data = { status, startedAt, finishedAt: new Date(), processed: result.processed, failed, detail: (result.detail ?? undefined) as Prisma.InputJsonValue | undefined };
    if (!result.processed && !failed) {
      const last = await prisma.jobRun.findFirst({ where: { name, status: "OK", processed: 0, startedAt: { gte: new Date(startedAt.getTime() - QUIET_ROW_MS) } }, orderBy: { startedAt: "desc" }, select: { id: true } });
      if (last) {
        await prisma.jobRun.update({ where: { id: last.id }, data });
        return { status, runId: last.id, result };
      }
    }
    const run = await prisma.jobRun.create({ data: { name, ...data }, select: { id: true } });
    return { status, runId: run.id, result };
  } catch (err) {
    const error = safeErrorMessage(err);
    await reportError(err, { source: "cron", route: name });
    const run = await prisma.jobRun.create({ data: { name, status: "FAILED", startedAt, finishedAt: new Date(), error }, select: { id: true } }).catch(() => null);
    return { status: "FAILED", runId: run?.id ?? "", error };
  } finally {
    await releaseJobLock(name, holder).catch(() => undefined);
  }
}

/** Últimas ejecuciones para la consola del super-admin. */
export async function recentJobRuns(limit = 50) {
  return prisma.jobRun.findMany({
    orderBy: { startedAt: "desc" },
    take: limit,
    select: {
      id: true,
      name: true,
      startedAt: true,
      finishedAt: true,
      status: true,
      processed: true,
      failed: true,
      error: true,
    },
  });
}

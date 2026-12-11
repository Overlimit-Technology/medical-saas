import { prisma } from "@/lib/prisma";
import { EXPECTED_JOBS, evaluateReadiness, type ReadinessGroup } from "./readiness";

/** Junta los datos reales para «Producción lista» (Super-admin › Sistema). */
export async function loadReadiness(crypto: { status: string; message: string }, now = new Date()): Promise<ReadinessGroup[]> {
  const names = EXPECTED_JOBS.map((j) => j.name);
  const year = now.getUTCFullYear();
  const [last, lastOk, holidays] = await Promise.all([
    prisma.jobRun.findMany({ where: { name: { in: names } }, distinct: ["name"], orderBy: { startedAt: "desc" }, select: { name: true, status: true, startedAt: true } }),
    prisma.jobRun.findMany({ where: { name: { in: names }, status: "OK" }, distinct: ["name"], orderBy: { startedAt: "desc" }, select: { name: true, startedAt: true } }),
    prisma.holiday.groupBy({ by: ["year"], where: { year: { in: [year, year + 1] } }, _count: { _all: true } }),
  ]);
  const okAt = new Map(lastOk.map((r) => [r.name, r.startedAt]));
  return evaluateReadiness({
    env: process.env,
    now,
    jobs: new Map(last.map((r) => [r.name, { lastStatus: r.status, lastAt: r.startedAt, lastOkAt: okAt.get(r.name) ?? null }])),
    holidaysByYear: new Map(holidays.map((h) => [h.year, h._count._all])),
    crypto: { status: crypto.status, message: crypto.message },
  });
}

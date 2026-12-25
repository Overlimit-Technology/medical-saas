import { prisma } from "@/lib/prisma";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { processCrmFlows } from "@/server/crm/dueFlows";
import { processScheduled } from "@/server/crm/scheduledMessages";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";
import { MessagingService } from "@/server/messaging/MessagingService";
import { sendAppointmentReminders } from "@/server/notifications/AppointmentReminders";
import { sweepExpiredDeposits } from "@/server/payments/DepositService";
import { WaitlistService } from "@/server/waitlist/WaitlistService";
import { WebhookService } from "@/server/webhooks/WebhookService";
import { runJob, type JobOutcome } from "./JobRunner";

/**
 * Avisos y tareas que dependen de la hora («2 horas antes», «sin confirmar», abonos vencidos…).
 *
 * Los revisan tres: Vercel cada 15 minutos de 7 a 22 h (`/api/cron/al-dia`, `schedules` de `vercel.json`), la propia app mientras alguien del equipo la tiene
 * abierta (`/api/avisos/al-dia`) y GitHub como respaldo (`/api/cron/*`, que en la práctica llega con horas de atraso).
 * Todos usan el mismo candado por proceso y cada proceso es idempotente: nadie recibe dos veces lo mismo.
 */
type FrequentJob = { name: string; lockMs?: number; ready?: () => boolean; run: () => Promise<JobOutcome> };

export const FREQUENT_JOBS: FrequentJob[] = [
  { name: "appointment-reminders-hourly", run: () => sendAppointmentReminders({ origin: configuredAppOrigin() ?? "", only: "hourly" }) },
  { name: "waitlist", run: async () => { const r = await WaitlistService.sweep(); return { processed: r.offered, failed: 0, detail: r }; } },
  { name: "payments", run: async () => { const r = await sweepExpiredDeposits(); return { processed: r.expired, failed: 0, detail: r }; } },
  { name: "appointment-automations", run: async () => { const r = await AppointmentAutomationService.sweep(); return { processed: r.done, failed: r.failed, detail: r }; } },
  { name: "messaging-queue", lockMs: 5 * 60_000, run: () => MessagingService.dispatchQueued(50) },
  { name: "crm-scheduled", lockMs: 5 * 60_000, ready: () => Boolean(process.env.CLINICAL_DATA_KEY) && !isCrmDemoMode(), run: processScheduled },
  { name: "crm-flows", run: processCrmFlows },
  { name: "webhooks", lockMs: 5 * 60_000, run: () => WebhookService.runCycle(new Date(), 15_000) },
];

/** Entre una revisión y otra del mismo proceso, venga de donde venga. */
const GAP_MS = 4 * 60_000;

/**
 * Solo la app publicada manda avisos por usarse: una copia local o de prueba apunta a otra base y podría escribirle a
 * alguien de verdad. `AVISOS_AL_USARSE=1` lo prende a mano para probar.
 */
export const noticesEnabled = (env: Record<string, string | undefined> = process.env) => env.VERCEL_ENV === "production" || env.AVISOS_AL_USARSE === "1";

/** Cuáles tocan ahora, primero el que lleva más tiempo sin revisarse: así ninguno se queda siempre al final. */
export function dueJobs<T extends { name: string }>(jobs: T[], locks: Array<{ name: string; updatedAt: Date; lockedUntil: Date }>, now: Date): T[] {
  const byName = new Map(locks.map((l) => [l.name, l]));
  const last = (j: T) => byName.get(j.name)?.updatedAt.getTime() ?? 0;
  return jobs
    .filter((j) => now.getTime() - last(j) >= GAP_MS && (byName.get(j.name)?.lockedUntil.getTime() ?? 0) <= now.getTime())
    .sort((a, b) => last(a) - last(b));
}

/** Revisa lo que ya toca, sin pasarse del tiempo que dura un pedido. Lo que no alcance queda para la próxima. */
export async function runDueJobs({ budgetMs = 40_000, now = new Date(), jobs = FREQUENT_JOBS }: { budgetMs?: number; now?: Date; jobs?: FrequentJob[] } = {}) {
  const started = Date.now();
  const locks = await prisma.jobLock.findMany({ where: { name: { in: jobs.map((j) => j.name) } }, select: { name: true, updatedAt: true, lockedUntil: true } });
  const ran: Array<{ name: string; status: string }> = [];
  for (const job of dueJobs(jobs, locks, now)) {
    if (Date.now() - started > budgetMs) break;
    if (job.ready && !job.ready()) continue;
    const run = await runJob(job.name, job.run, { lockMs: job.lockMs, quiet: true });
    ran.push({ name: job.name, status: run.status });
  }
  return ran;
}

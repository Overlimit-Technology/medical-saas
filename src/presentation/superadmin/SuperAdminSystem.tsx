"use client";

import { Clock3 } from "lucide-react";
import { Badge, EmptyState, PageHeader } from "./SuperAdminPrimitives";

export type JobRunRow = {
  id: string;
  name: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  processed: number;
  failed: number;
  error: string | null;
};

const STATUS: Record<string, { label: string; tone: "emerald" | "amber" | "rose" | "slate" | "cyan" }> = {
  OK: { label: "Correcta", tone: "emerald" },
  PARTIAL: { label: "Con fallas", tone: "amber" },
  FAILED: { label: "Falló", tone: "rose" },
  SKIPPED: { label: "Omitida", tone: "slate" },
  RUNNING: { label: "En curso", tone: "cyan" },
};

const JOB_LABEL: Record<string, string> = {
  "appointment-reminders": "Recordatorios de citas",
  "satisfaction-surveys": "Encuestas de satisfacción",
  "crm-flows": "Automatizaciones y campañas del CRM",
  "crm-scheduled": "Mensajes programados y envíos masivos",
  "messaging-queue": "Mensajes en espera por horas de silencio",
  "appointment-reminders-hourly": "Recordatorios «N horas antes»",
  "waitlist": "Lista de espera: vencer ofertas y ofrecer al siguiente grupo",
  "appointment-automations": "Tareas automáticas de citas",
  "payables-due": "Avisos de cuentas por pagar",
};

function formatChileDateTime(value: string) {
  return new Intl.DateTimeFormat("es-CL", {
    timeZone: "America/Santiago",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function duration(run: JobRunRow) {
  if (!run.finishedAt) return "—";
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export default function SuperAdminSystem({
  runs,
  children,
}: {
  runs: JobRunRow[];
  /** Otros indicadores del sistema (por ejemplo, el cifrado clínico). */
  children?: React.ReactNode;
}) {
  // Última ejecución de cada proceso, para ver de un vistazo si alguno dejó de correr.
  const latest = new Map<string, JobRunRow>();
  for (const run of runs) if (!latest.has(run.name)) latest.set(run.name, run);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Plataforma"
        title="Sistema"
        description="Procesos programados (crons) y chequeos de salud. Las horas están en hora de Chile."
      />

      {children}

      <section className="rounded-xl border border-line bg-surface p-5 shadow-sm">
        <h2 className="text-base font-semibold text-ink">Última ejecución de cada proceso</h2>
        {latest.size === 0 ? (
          <div className="mt-4">
            <EmptyState title="Todavía no corre ningún proceso programado">
              Cuando Vercel Cron o el programador externo llamen a /api/cron/*, cada ejecución aparecerá aquí.
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {Object.keys(JOB_LABEL)
              .filter((name) => latest.has(name))
              .concat(Array.from(latest.keys()).filter((name) => !(name in JOB_LABEL)))
              .map((name) => {
                const run = latest.get(name)!;
                const status = STATUS[run.status] ?? STATUS.RUNNING;
                return (
                  <li key={name} className="flex items-start justify-between gap-3 rounded-lg border border-line p-4">
                    <div>
                      <p className="text-sm font-semibold text-ink">{JOB_LABEL[name] ?? name}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-ink-2">
                        <Clock3 className="h-3.5 w-3.5" aria-hidden />
                        {formatChileDateTime(run.startedAt)} · {run.processed} procesados
                        {run.failed ? ` · ${run.failed} con error` : ""}
                      </p>
                    </div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </li>
                );
              })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-line bg-surface p-5 shadow-sm">
        <h2 className="text-base font-semibold text-ink">Historial de ejecuciones</h2>
        {runs.length === 0 ? (
          <p className="mt-3 text-sm text-ink-2">Sin ejecuciones registradas.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.08em] text-ink-3">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Proceso</th>
                  <th className="py-2 pr-3 font-semibold">Inicio</th>
                  <th className="py-2 pr-3 font-semibold">Duración</th>
                  <th className="py-2 pr-3 font-semibold">Procesados</th>
                  <th className="py-2 pr-3 font-semibold">Estado</th>
                  <th className="py-2 font-semibold">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((run) => {
                  const status = STATUS[run.status] ?? STATUS.RUNNING;
                  return (
                    <tr key={run.id}>
                      <td className="py-2 pr-3 text-ink">{JOB_LABEL[run.name] ?? run.name}</td>
                      <td className="py-2 pr-3 text-ink-2">{formatChileDateTime(run.startedAt)}</td>
                      <td className="py-2 pr-3 text-ink-2">{duration(run)}</td>
                      <td className="py-2 pr-3 text-ink-2">
                        {run.processed}
                        {run.failed ? <span className="text-danger"> · {run.failed} con error</span> : null}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </td>
                      <td className="max-w-[280px] truncate py-2 text-xs text-ink-2" title={run.error ?? undefined}>
                        {run.error ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

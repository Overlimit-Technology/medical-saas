"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Mail, Timer, Zap } from "lucide-react";
import type { SuperAdminPlatformData, SuperAdminTrialRow } from "./platformTypes";
import { Badge, formatDate, PageHeader, ProgressBar, StatTile } from "./SuperAdminPrimitives";

type TrialFilter = "all" | SuperAdminTrialRow["status"];

function statusLabel(status: SuperAdminTrialRow["status"]) {
  if (status === "active") return "Activo";
  if (status === "converted") return "Convertido";
  return "Vencido";
}

function statusTone(status: SuperAdminTrialRow["status"]): "emerald" | "teal" | "rose" {
  if (status === "active") return "emerald";
  if (status === "converted") return "teal";
  return "rose";
}

function TrialProgress({ trial }: { trial: SuperAdminTrialRow }) {
  const pct = Math.min(100, Math.round((trial.usedDays / trial.totalDays) * 100));
  const tone = trial.remainingDays <= 5 ? "rose" : trial.remainingDays <= 10 ? "amber" : "teal";

  return (
    <div className="min-w-[150px]">
      <ProgressBar value={pct} tone={tone} />
      <div className="mt-1 flex justify-between text-xs text-ink-2">
        <span>Dia {trial.usedDays} de {trial.totalDays}</span>
        <span className={trial.remainingDays <= 7 ? "font-semibold text-warning" : ""}>
          {trial.remainingDays}d restantes
        </span>
      </div>
    </div>
  );
}

export default function SuperAdminTrials({ data }: { data: SuperAdminPlatformData }) {
  const [filter, setFilter] = useState<TrialFilter>("all");

  const filtered = useMemo(
    () => data.trials.filter((trial) => filter === "all" || trial.status === filter),
    [data.trials, filter]
  );
  const active = data.trials.filter((trial) => trial.status === "active");
  const expiringSoon = active.filter((trial) => trial.remainingDays <= 7);
  const converted = data.trials.filter((trial) => trial.status === "converted");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Plataforma"
        title="Trials"
        description="Seguimiento de periodos de prueba calculado desde la fecha de creacion de cada clínica."
      />

      <div className="grid gap-4 md:grid-cols-3">
        <StatTile label="Trials activos" value={active.length} icon={Timer} tone="cyan" />
        <StatTile label="Vencen pronto" value={expiringSoon.length} sub="próximos 7 días" icon={AlertTriangle} tone="amber" />
        <StatTile label="Convertidos" value={converted.length} icon={Zap} tone="emerald" />
      </div>

      {expiringSoon.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-warning sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">
                {expiringSoon.length} trial{expiringSoon.length === 1 ? "" : "s"} por vencer
              </p>
              <p className="text-sm text-warning">{expiringSoon.map((trial) => trial.clinicName).join(", ")}</p>
            </div>
          </div>
          <a
            href={`mailto:${expiringSoon[0].contactEmail}`}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-warning/30 bg-surface px-3 py-2 text-sm font-semibold text-warning transition hover:bg-warning-soft"
          >
            <Mail className="h-4 w-4" />
            Contactar primero
          </a>
        </section>
      )}

      <div className="flex w-fit rounded-lg border border-line bg-surface p-1 shadow-sm">
        {[
          ["all", "Todos"],
          ["active", "Activos"],
          ["converted", "Convertidos"],
          ["expired", "Vencidos"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value as TrialFilter)}
            className={`rounded-md px-3 py-2 text-sm font-semibold transition ${
              filter === value ? "bg-[#0e88ab] text-white" : "text-ink-2 hover:bg-surface-2"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-[0.08em] text-ink-3">
                <th className="px-5 py-3 font-semibold">Clínica</th>
                <th className="px-5 py-3 font-semibold">Contacto</th>
                <th className="px-5 py-3 font-semibold">Periodo</th>
                <th className="px-5 py-3 font-semibold">Progreso</th>
                <th className="px-5 py-3 font-semibold">Estado</th>
                <th className="px-5 py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((trial) => (
                <tr key={trial.clinicId} className="border-b border-line last:border-b-0">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-sm font-black text-[#0e88ab]">
                        {trial.clinicName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="font-semibold text-ink">{trial.clinicName}</p>
                        <p className="text-xs text-ink-2">{trial.totalUsers} usuarios</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <p className="font-semibold text-ink">{trial.contactName}</p>
                    <p className="text-xs text-ink-2">{trial.contactEmail}</p>
                  </td>
                  <td className="px-5 py-4 text-ink-2">
                    <p>{formatDate(trial.startAt)}</p>
                    <p className="text-xs text-ink-3">{formatDate(trial.endAt)}</p>
                  </td>
                  <td className="px-5 py-4">
                    {trial.status === "active" ? (
                      <TrialProgress trial={trial} />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-ink-2">
                        <CheckCircle2 className="h-4 w-4" />
                        Ciclo cerrado
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <Badge tone={statusTone(trial.status)}>{statusLabel(trial.status)}</Badge>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-2">
                      <a
                        href={`mailto:${trial.contactEmail}`}
                        className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink transition hover:bg-surface-2"
                      >
                        Contactar
                      </a>
                      <Link
                        href="/super-admin/clinicas"
                        className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink transition hover:bg-surface-2"
                      >
                        Ver clínica
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

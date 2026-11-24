"use client";

import { useEffect, useMemo, useState } from "react";
import type { AiQuotaDto, ClientAiUsageDto } from "@/server/super-admin/gestion/dto";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import Select from "@/presentation/common/Select";
import { EmptyState, ProgressBar } from "../../SuperAdminPrimitives";
import { BarChart } from "../../dashboard/charts";
import { api } from "../../dashboard/format";
import { btnDanger, btnGhost, btnPrimary } from "../../dashboard/ui";
import { ErrorBox, InfoList, LoadingRows, Panel, useApiData } from "../GestionUi";
import {
  AI_RULE_LABEL,
  aiBarTone,
  chileDate,
  chileToday,
  formatPct,
  formatTokens,
  formatUsd,
  periodLabel,
  shiftPeriod,
} from "../labels";

// Pestana Consumo de IA: tokens por funcion y por dia del mes elegido, cuota, costo estimado y pausa manual.
export default function ClientAiTab({
  clinic,
  refreshKey,
  onAdjust,
  onAiChanged,
}: {
  clinic: { id: string; name: string };
  refreshKey: number;
  onAdjust: () => void;
  onAiChanged: (ai: AiQuotaDto) => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const current = useMemo(() => chileToday().period, []);
  const [month, setMonth] = useState(current);
  const [toggling, setToggling] = useState(false);
  const { data, error, loading, reload } = useApiData<ClientAiUsageDto>(
    `/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/ai-usage?month=${month}`
  );

  useEffect(() => {
    if (refreshKey > 0) reload();
  }, [refreshKey, reload]);

  const months = useMemo(
    () => Array.from({ length: 6 }, (_, i) => shiftPeriod(current, -i)).map((p) => ({ value: p, label: periodLabel(p) })),
    [current]
  );

  const togglePause = async (quota: AiQuotaDto) => {
    const pausing = !quota.paused;
    const ok = await confirm({
      title: pausing ? `¿Pausar la IA de ${clinic.name}?` : `¿Reanudar la IA de ${clinic.name}?`,
      message: pausing
        ? "Todas sus funciones de IA (asistente de reservas, bandeja, fichas) dejarán de responder con un aviso claro hasta que la reanudes. El resto de la plataforma sigue funcionando."
        : "Sus funciones de IA vuelven a funcionar según su cuota y regla.",
      confirmLabel: pausing ? "Pausar IA" : "Reanudar IA",
      tone: pausing ? "danger" : "default",
    });
    if (!ok) return;
    setToggling(true);
    try {
      const res = await api<{ ai: AiQuotaDto; notice?: string }>(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/ai`, {
        method: "PATCH",
        json: { paused: pausing },
      });
      toast({ message: `${pausing ? "IA pausada" : "IA reanudada"} para ${clinic.name}.${res.notice ? ` ${res.notice}` : ""}`, tone: "success" });
      onAiChanged(res.ai);
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo cambiar la pausa de la IA.", tone: "error" });
    } finally {
      setToggling(false);
    }
  };

  const monthSelect = (
    <div className="w-40">
      <Select className="!border-line !bg-white" ariaLabel="Mes" size="sm" value={month} onChange={setMonth} options={months} />
    </div>
  );

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <LoadingRows label="Cargando consumo de IA" />;

  const q = data.quota;
  const isCurrent = data.month === current;
  const maxFeature = Math.max(1, ...data.byFeature.map((f) => f.tokens));

  return (
    <div className={`grid gap-4 lg:grid-cols-3 ${loading ? "opacity-70" : ""}`}>
      <Panel
        title={`Tokens por función · ${periodLabel(data.month)}`}
        className="lg:col-span-2"
        actions={monthSelect}
      >
        {data.byFeature.length === 0 ? (
          <EmptyState title="Sin uso de IA en este mes">Cuando el cliente use funciones de IA, el consumo aparecerá aquí.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {data.byFeature.map((f) => (
              <li key={f.feature}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-ink">{f.label}</span>
                  <span className="shrink-0 tabular-nums text-ink-2">
                    {formatTokens(f.tokens)} · {formatUsd(f.estimatedCostUsd)}
                  </span>
                </div>
                <div className="mt-1" aria-hidden="true">
                  <ProgressBar value={(f.tokens / maxFeature) * 100} tone="teal" />
                </div>
              </li>
            ))}
          </ul>
        )}
        {data.byDay.some((d) => d.tokens > 0) && (
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-semibold text-ink">Tokens por día</h3>
            <BarChart
              ariaLabel={`Tokens de IA por día en ${periodLabel(data.month)}`}
              points={data.byDay.map((d) => ({ label: d.date.slice(8, 10), tooltipLabel: chileDate(`${d.date}T12:00:00-03:00`), values: { tokens: d.tokens } }))}
              series={[{ key: "tokens", label: "Tokens", color: "#0e88ab", format: (v) => formatTokens(v) }]}
              yFormat={(v) => formatTokens(v)}
            />
          </div>
        )}
      </Panel>

      <Panel title="Cuota y costo">
        <InfoList
          items={[
            { label: "Tokens usados", value: formatTokens(q.usedTokens) },
            {
              label: q.overrideQuota !== null ? "Cuota propia" : "Cuota del plan",
              value: q.quota === null ? "Sin cuota" : formatTokens(q.quota),
            },
            { label: "Uso de la cuota", value: formatPct(q.pct) },
            { label: "Costo estimado", value: formatUsd(q.estimatedCostUsd) },
            { label: "Regla", value: `${AI_RULE_LABEL[q.rule]}${q.ruleIsDefault ? " (global)" : ""}` },
            ...(q.overageTokens > 0 ? [{ label: "Exceso", value: formatTokens(q.overageTokens) }] : []),
            ...(data.blockedCalls > 0 ? [{ label: "Llamadas bloqueadas", value: String(data.blockedCalls) }] : []),
            { label: "Reinicio de cuota", value: chileDate(q.resetsAt, false) },
          ]}
        />
        {q.quota !== null && (
          <div className="mt-3" aria-hidden="true">
            <ProgressBar value={q.pct ?? 0} tone={aiBarTone(q.pct)} />
          </div>
        )}
        {q.paused && (
          <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">La IA de este cliente está pausada.</p>
        )}
        {!q.paused && q.blocking && (
          <p className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
            Cuota agotada con regla Pausar: la IA está detenida hasta el reinicio o hasta ampliar la cuota.
          </p>
        )}
        {!isCurrent && <p className="mt-3 text-xs text-ink-3">La cuota y la regla corresponden al mes en curso.</p>}
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" className={btnPrimary} onClick={onAdjust}>
            Ampliar cuota
          </button>
          <button
            type="button"
            className={q.paused ? btnGhost : btnDanger}
            disabled={toggling}
            onClick={() => void togglePause(q)}
          >
            {toggling ? "Guardando..." : q.paused ? "Reanudar IA de este cliente" : "Pausar IA de este cliente"}
          </button>
        </div>
      </Panel>
    </div>
  );
}

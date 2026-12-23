"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { Card, CardHeader, ErrorState, Field, Input, KpiCard, SkeletonRows, formatCLP } from "@/presentation/ui";
import { PageHead, Segmented, View } from "@/presentation/ui/zs";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { FLOW_SOURCE_LABEL, isOutflow, type FlowResult, type Projection } from "@/lib/cashflow/flow";
import { monthLabel } from "@/lib/expenses/summary";

type Mode = "dia" | "mes";
type Data = { flow: FlowResult & { hasData: boolean }; projection: Projection; desde: string; hasta: string };

const INCOME = "#0f9d8a";
const OUTFLOW = "#e07a5f";
const LINE = "#1f2f4a";

const shortDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Columnas de ingresos (arriba) y egresos (abajo) con el saldo acumulado como línea. */
function FlowChart({ buckets, label }: { buckets: FlowResult["buckets"]; label: (k: string) => string }) {
  const W = 760;
  const H = 220;
  const pad = 24;
  const n = Math.max(1, buckets.length);
  const maxBar = Math.max(1, ...buckets.map((b) => Math.max(b.income, b.outflow)));
  const cum = buckets.map((b) => b.cumulative);
  const minC = Math.min(0, ...cum);
  const maxC = Math.max(1, ...cum);
  const mid = H / 2;
  const colW = (W - pad * 2) / n;
  const barW = Math.max(2, Math.min(18, colW * 0.6));
  const y = (v: number) => pad + ((maxC - v) / (maxC - minC || 1)) * (H - pad * 2);
  const points = buckets.map((b, i) => `${pad + colW * i + colW / 2},${y(b.cumulative)}`).join(" ");
  const every = Math.ceil(n / 8);
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} className="h-auto w-full" role="img" aria-label="Ingresos, egresos y saldo acumulado por período">
      <line x1={pad} x2={W - pad} y1={mid} y2={mid} stroke="currentColor" className="text-line" />
      {buckets.map((b, i) => {
        const x = pad + colW * i + (colW - barW) / 2;
        const hi = (b.income / maxBar) * (mid - pad);
        const ho = (b.outflow / maxBar) * (mid - pad);
        return (
          <g key={b.key}>
            <title>{`${label(b.key)}: entró ${formatCLP(b.income)}, salió ${formatCLP(b.outflow)}, saldo ${formatCLP(b.cumulative)}`}</title>
            <rect x={x} y={mid - hi} width={barW} height={hi} rx={2} fill={INCOME} />
            <rect x={x} y={mid} width={barW} height={ho} rx={2} fill={OUTFLOW} />
            {i % every === 0 ? (
              <text x={x + barW / 2} y={H + 14} textAnchor="middle" fontSize={10} className="fill-ink-3">
                {label(b.key)}
              </text>
            ) : null}
          </g>
        );
      })}
      {n > 1 ? <polyline points={points} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" /> : null}
    </svg>
  );
}

function Legend() {
  return (
    <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-ink-3">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: INCOME }} />
        Ingresos
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: OUTFLOW }} />
        Egresos
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-0.5 w-3" style={{ background: LINE }} />
        Saldo acumulado
      </span>
    </div>
  );
}

function Breakdown({ title, rows, total }: { title: string; rows: Array<{ name: string; total: number }>; total: number }) {
  return (
    <div>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-2">Nada en el período.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.name} className="text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-ink">{r.name}</span>
                <span className="tabular-nums text-ink">
                  {formatCLP(r.total)} <span className="text-ink-3">· {Math.round((r.total / Math.max(1, total)) * 100)} %</span>
                </span>
              </div>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.total / Math.max(1, total)) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** OP04 · Caja › Flujo: lo que entró y salió por día o mes, la tendencia y la proyección de 30 días. */
export default function CashFlow() {
  const today = chileDateString(new Date());
  const [mode, setMode] = useState<Mode>("dia");
  const [range, setRange] = useState({ desde: addDaysToDateString(today, -29), hasta: today });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const query = useMemo(() => new URLSearchParams({ desde: range.desde, hasta: range.hasta, agrupar: mode }).toString(), [range, mode]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/cashflow?${query}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo cargar el flujo de caja.");
      setData(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el flujo de caja.");
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeMode = (m: Mode) => {
    setMode(m);
    setRange(
      m === "mes" ? { desde: `${addDaysToDateString(today, -330).slice(0, 7)}-01`, hasta: today } : { desde: addDaysToDateString(today, -29), hasta: today },
    );
  };

  const label = (k: string) => (mode === "mes" ? monthLabel(k) : shortDay(k));
  const flow = data?.flow;
  const proj = data?.projection;
  const TrendIcon = flow?.trend.direction === "up" ? TrendingUp : flow?.trend.direction === "down" ? TrendingDown : Minus;
  const trendText = !flow
    ? ""
    : flow.trend.direction === "flat"
      ? "Estable"
      : `${flow.trend.direction === "up" ? "Sube" : "Baja"}${flow.trend.change !== null ? ` ${Math.abs(flow.trend.change)} %` : ""}`;
  const outflowTotal = flow?.outflowByCategory.reduce((a, r) => a + r.total, 0) ?? 0;
  const incomeTotal = flow?.incomeByMethod.reduce((a, r) => a + r.total, 0) ?? 0;

  return (
    <View label="Entradas y salidas">
      <Link href="/caja" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Caja
      </Link>
      <PageHead
        tag="Caja"
        title="Entradas"
        accent="y salidas"
        lead="Lo que entró (cobros de la caja, otros ingresos y pagos de convenios) y lo que salió (devoluciones y gastos pagados), y lo que se espera en los próximos 30 días."
        actions={
          <>
          <a href="/caja/historial" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white/70 px-4 text-[13px] font-medium text-ink hover:border-accent">Historial anterior</a>
          <a
            href={`/api/cashflow?${query}&formato=csv`}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white/70 px-4 text-[13px] font-medium text-ink hover:border-accent"
          >
            <Download className="h-4 w-4" />
            Exportar a Excel
          </a>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            label="Agrupar"
            value={mode}
            onChange={changeMode}
            items={[
              { id: "dia", label: "Por día" },
              { id: "mes", label: "Por mes" },
            ]}
          />
          <Field label="Desde">
            <Input type="date" value={range.desde} max={range.hasta} onChange={(e) => e.target.value && setRange({ ...range, desde: e.target.value })} />
          </Field>
          <Field label="Hasta">
            <Input type="date" value={range.hasta} min={range.desde} onChange={(e) => e.target.value && setRange({ ...range, hasta: e.target.value })} />
          </Field>
        </div>
      </Card>

      {error ? (
        <Card>
          <ErrorState title={error} onRetry={() => void load()} />
        </Card>
      ) : !flow || !proj ? (
        <Card>
          <SkeletonRows rows={4} label="Cargando flujo de caja" />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
            <KpiCard label="Ingresos" value={flow.totals.income} format={formatCLP} />
            <KpiCard label="Egresos" value={flow.totals.outflow} format={formatCLP} />
            <KpiCard highlight label="Saldo del período" value={flow.totals.net} format={formatCLP} />
            <div className="flex min-h-[124px] flex-col justify-between rounded-2xl border border-line bg-surface p-4 shadow-card">
              <span className="text-sm font-medium text-ink-2">Tendencia del neto</span>
              <span className="flex items-center gap-2 text-2xl font-semibold text-ink">
                <TrendIcon className="h-6 w-6" aria-hidden />
                {trendText}
              </span>
              <span className="text-[12.5px] text-ink-3">Segunda mitad del período contra la primera.</span>
            </div>
          </div>

          <Card>
            <CardHeader title={mode === "mes" ? "Por mes" : "Por día"} description="Pasa el cursor sobre una columna para ver el detalle." />
            {flow.hasData ? (
              <>
                <FlowChart buckets={flow.buckets} label={label} />
                <Legend />
              </>
            ) : (
              <p className="text-sm text-ink-2">No hubo movimientos en este período.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="De dónde vino y en qué se fue" />
            <div className="grid gap-6 lg:grid-cols-3">
              <div>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">Por origen</h3>
                {flow.bySource.length === 0 ? (
                  <p className="text-sm text-ink-2">Nada en el período.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {flow.bySource.map((x) => (
                      <li key={x.source} className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-b-0">
                        <span className="text-ink">{FLOW_SOURCE_LABEL[x.source]}</span>
                        <span className={`tabular-nums ${isOutflow(x.source) ? "text-[var(--err-text)]" : "text-ink"}`}>
                          {isOutflow(x.source) ? "−" : "+"}
                          {formatCLP(x.total)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Breakdown title="Ingresos por medio" rows={flow.incomeByMethod} total={incomeTotal} />
              <Breakdown title="Egresos por categoría" rows={flow.outflowByCategory} total={outflowTotal} />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Proyección a 30 días"
              description={`Del ${shortDay(proj.from)} al ${shortDay(proj.to)}. Citas agendadas por su precio × asistencia histórica (${Math.round(
                proj.attendance.rate * 100,
              )} %${proj.attendance.hasHistory ? `, ${proj.attendance.sample} citas de los últimos 90 días` : ""}), más lo por cobrar a convenios y menos lo por pagar.`}
            />
            {proj.notices.length ? (
              <ul
                role="status"
                className="mb-4 flex flex-col gap-1 rounded-2xl border border-[#e8a020]/40 bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn-text)]"
              >
                {proj.notices.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
            <div className="grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <KpiCard label={`Citas (${proj.counts.appointments})`} value={proj.totals.appointments} format={formatCLP} />
              <KpiCard label="Por cobrar a convenios" value={proj.totals.receivables} format={formatCLP} />
              <KpiCard label="Por pagar" value={proj.totals.payables} format={formatCLP} lowerIsBetter />
              <KpiCard highlight label="Resultado esperado" value={proj.totals.net} format={formatCLP} />
            </div>
            {proj.totals.appointments + proj.totals.receivables + proj.totals.payables === 0 ? (
              <p className="mt-4 text-sm text-ink-2">No hay montos que proyectar en los próximos 30 días.</p>
            ) : (
              <div className="mt-4">
                <FlowChart
                  buckets={proj.days.map((d) => ({
                    key: d.date,
                    income: d.appointments + d.receivables,
                    outflow: d.payables,
                    net: d.net,
                    cumulative: d.cumulative,
                  }))}
                  label={shortDay}
                />
                <Legend />
              </div>
            )}
            {proj.counts.receivablesOutside || proj.counts.payablesOutside ? (
              <p className="mt-3 text-[12.5px] text-ink-3">
                Fuera de los 30 días: {proj.counts.receivablesOutside} cobro(s) a convenios y {proj.counts.payablesOutside} pago(s) que vencen después.
              </p>
            ) : null}
          </Card>
        </>
      )}
    </View>
  );
}

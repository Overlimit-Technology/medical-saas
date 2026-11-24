"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Banknote, Building2, Clock, Plus, Sparkles } from "lucide-react";
import type { RequiresActionReason, ResumenDto } from "@/server/super-admin/gestion/dto";
import { Badge, EmptyState, PageHeader, ProgressBar, StatTile } from "../SuperAdminPrimitives";
import { DonutChart, LineChart } from "../dashboard/charts";
import { clp, clpShort, monthLabel } from "../dashboard/format";
import { btnGhost, btnPrimary } from "../dashboard/ui";
import ClientActionHost, { type ClientAction } from "./ClientActionHost";
import { ErrorBox, LoadingRows, Panel, tableHead, td, th, useApiData } from "./GestionUi";
import { aiBarTone, chileToday, formatPct, formatTokens, formatUsd, type Tone } from "./labels";

const ALERT_STYLE: Record<ResumenDto["alerts"][number]["key"], { cls: string; icon: typeof AlertTriangle }> = {
  vencidos: { cls: "border-amber-200 bg-warning-soft text-warning", icon: Banknote },
  pruebas: { cls: "border-cyan-200 bg-accent-soft text-accent-strong", icon: Clock },
  ia: { cls: "border-rose-200 bg-danger-soft text-danger", icon: Sparkles },
};

const REASON_TONE: Record<RequiresActionReason, Tone> = {
  PAGO_VENCIDO: "amber",
  GRACIA_VENCIDA: "amber",
  PRUEBA_TERMINA: "cyan",
  PRUEBA_VENCIDA: "cyan",
  IA_CUOTA: "rose",
  SUSPENDIDO_IMPAGO: "slate",
  USUARIOS_SOBRE_PLAN: "violet",
};

const CTA_LABEL: Record<ResumenDto["requiresAction"][number]["cta"], string> = {
  REGISTRAR_PAGO: "Registrar pago",
  VER_CLIENTE: "Ver cliente",
  AJUSTAR_CUOTA: "Ajustar cuota",
  REACTIVAR: "Reactivar",
};

const STATE_SLICES = [
  { key: "activo", label: "Activos", color: "#10b981", filter: "activo" },
  { key: "prueba", label: "En prueba", color: "#0e88ab", filter: "prueba" },
  { key: "vencido", label: "Pago vencido", color: "#f59e0b", filter: "vencido" },
  { key: "suspendido", label: "Suspendidos", color: "#f43f5e", filter: "suspendido" },
] as const;

const TODO_PREVIEW = 8;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const pctText = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-CL", { maximumFractionDigits: 1 })} %`;

// Resumen de la gestion (artboard 1): alertas, 4 indicadores, MRR de 6 meses, estados, "Requiere accion" e IA del mes.
export default function GestionResumen() {
  const router = useRouter();
  const { data, error, loading, reload } = useApiData<ResumenDto>("/api/super-admin/gestion/resumen");
  const [action, setAction] = useState<ClientAction | null>(null);
  const [showAll, setShowAll] = useState(false);
  const today = useMemo(() => chileToday(), []);

  const done = useCallback(() => {
    setAction(null);
    reload();
  }, [reload]);

  const runCta = (item: ResumenDto["requiresAction"][number]) => {
    const clinic = { id: item.clinicId, name: item.name };
    if (item.cta === "REGISTRAR_PAGO") setAction({ kind: "payment", clinic });
    else if (item.cta === "REACTIVAR") setAction({ kind: "reactivate", clinic });
    else if (item.cta === "AJUSTAR_CUOTA") setAction({ kind: "ai", clinic });
    else router.push(`/super-admin/clientes/${encodeURIComponent(item.clinicId)}`);
  };

  const header = (
    <PageHeader
      eyebrow={capitalize(monthLabel(today.period, true))}
      title="Resumen"
      description="Lo que pasa hoy con tus clientes, cobros y consumo de IA."
      actions={
        <Link href="/super-admin/clientes/nuevo" className={btnPrimary}>
          <Plus className="h-4 w-4" />
          Nuevo cliente
        </Link>
      }
    />
  );

  if (error && !data) {
    return (
      <div className="space-y-5">
        {header}
        <ErrorBox message={error} onRetry={reload} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 shadow-sm">
          <LoadingRows rows={6} label="Cargando resumen" />
        </div>
      </div>
    );
  }

  const k = data.kpis;
  const s = data.states;
  const totalClients = s.activo + s.prueba + s.vencido + s.suspendido;
  const prevMonth = data.mrrSeries.length >= 2 ? data.mrrSeries[data.mrrSeries.length - 2].month : null;
  const todo = showAll ? data.requiresAction : data.requiresAction.slice(0, TODO_PREVIEW);
  const maxTop = Math.max(1, ...data.ai.top.map((t) => t.tokens));

  return (
    <div className={`space-y-5 transition-opacity ${loading ? "opacity-70" : ""}`} aria-busy={loading}>
      {header}

      {data.alerts.length > 0 && (
        <section aria-label="Alertas" className="grid gap-3 md:grid-cols-3">
          {data.alerts.map((a) => {
            const st = ALERT_STYLE[a.key];
            const Icon = st.icon;
            return (
              <Link
                key={a.key}
                href={a.href}
                className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-sm transition hover:brightness-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${st.cls}`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{a.text}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            );
          })}
        </section>
      )}

      <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Clientes activos"
          value={k.activos}
          sub={k.activosDelta === 0 ? "Sin altas ni bajas este mes" : `${signed(k.activosDelta)} altas netas este mes`}
          icon={Building2}
          tone="emerald"
        />
        <StatTile
          label="En prueba gratuita"
          value={k.enPrueba}
          sub={k.pruebasEstaSemana > 0 ? `${k.pruebasEstaSemana} ${k.pruebasEstaSemana === 1 ? "vence" : "vencen"} esta semana` : "Ninguna vence esta semana"}
          icon={Clock}
          tone="cyan"
        />
        <StatTile
          label="Ingreso recurrente (MRR)"
          value={clp(k.mrr)}
          sub={k.mrrDeltaPct === null ? "Sin mes anterior para comparar" : `${pctText(k.mrrDeltaPct)} respecto a ${prevMonth ? monthLabel(prevMonth, true).replace(/ de \d{4}$/, "") : "el mes anterior"}`}
          icon={Banknote}
          tone="teal"
        />
        <StatTile
          label="Vencido por cobrar"
          value={clp(k.vencidoMonto)}
          sub={k.vencidoClientes === 0 ? "Nadie con pagos vencidos" : `${k.vencidoClientes} ${k.vencidoClientes === 1 ? "cliente" : "clientes"}`}
          icon={AlertTriangle}
          tone={k.vencidoMonto > 0 ? "amber" : "slate"}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel title="Ingreso mensual recurrente (MRR)" description="Últimos 6 meses · CLP" className="xl:col-span-2">
          {data.mrrSeries.every((m) => m.mrr === 0) ? (
            <EmptyState title="Todavía no hay ingreso recurrente">
              El MRR se calcula con el precio mensual de los clientes activos.
            </EmptyState>
          ) : (
            <LineChart
              ariaLabel={`MRR de los últimos 6 meses: ${data.mrrSeries.map((m) => `${monthLabel(m.month)} ${clp(m.mrr)}`).join(", ")}`}
              points={data.mrrSeries.map((m) => ({ label: capitalize(monthLabel(m.month)), tooltipLabel: capitalize(monthLabel(m.month, true)), values: { mrr: m.mrr } }))}
              series={[{ key: "mrr", label: "MRR", color: "#0e88ab", format: clp }]}
              yFormat={clpShort}
            />
          )}
        </Panel>

        <Panel title="Estado de los clientes">
          {totalClients === 0 ? (
            <EmptyState title="Todavía no hay clientes">
              <Link href="/super-admin/clientes/nuevo" className="font-semibold text-accent-strong underline">
                Crear el primer cliente
              </Link>
            </EmptyState>
          ) : (
            <DonutChart
              ariaLabel={`Clientes por estado: ${STATE_SLICES.map((x) => `${x.label} ${s[x.key]}`).join(", ")}`}
              centerLabel="clientes"
              slices={STATE_SLICES.map((x) => ({ key: x.key, label: x.label, value: s[x.key], color: x.color }))}
              onSelect={(key) => {
                const f = STATE_SLICES.find((x) => x.key === key);
                if (f) router.push(`/super-admin/clientes?estado=${f.filter}`);
              }}
            />
          )}
          <Link href="/super-admin/clientes" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline">
            Ver todos los clientes <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel
          title="Requiere acción"
          description={data.requiresAction.length > 0 ? `${data.requiresAction.length} ${data.requiresAction.length === 1 ? "pendiente" : "pendientes"}` : undefined}
          className="xl:col-span-2"
        >
          {data.requiresAction.length === 0 ? (
            <EmptyState title="Nada pendiente">No hay pagos vencidos, pruebas por terminar ni clientes cerca de su cuota de IA.</EmptyState>
          ) : (
            <>
              <div className="-mx-5 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <caption className="sr-only">Clientes que requieren acción</caption>
                  <thead className={tableHead}>
                    <tr>
                      <th scope="col" className={th}>Cliente</th>
                      <th scope="col" className={th}>Motivo</th>
                      <th scope="col" className={`${th} text-right`}>Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {todo.map((item, i) => (
                      <tr key={`${item.clinicId}-${item.reason}-${i}`}>
                        <td className={td}>
                          <Link
                            href={`/super-admin/clientes/${encodeURIComponent(item.clinicId)}`}
                            className="font-semibold text-ink hover:text-[#0e88ab] focus:outline-none focus-visible:underline"
                          >
                            {item.name}
                          </Link>
                        </td>
                        <td className={td}>
                          <Badge tone={REASON_TONE[item.reason]}>{item.text.replace(/\.$/, "")}</Badge>
                        </td>
                        <td className={`${td} text-right`}>
                          <button
                            type="button"
                            onClick={() => runCta(item)}
                            aria-label={`${CTA_LABEL[item.cta]}: ${item.name}`}
                            className={
                              item.cta === "VER_CLIENTE"
                                ? "inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                                : "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-[#0e88ab] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0b7897] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                            }
                          >
                            {CTA_LABEL[item.cta]}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.requiresAction.length > TODO_PREVIEW && (
                <button type="button" className={`${btnGhost} mt-3`} onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                  {showAll ? "Ver menos" : `Ver los ${data.requiresAction.length}`}
                </button>
              )}
            </>
          )}
        </Panel>

        <Panel title="Consumo de IA" description="Este mes">
          <p className="text-3xl font-bold leading-none text-ink">{formatTokens(data.ai.tokens)}</p>
          <p className="mt-1 text-sm text-ink-2">
            tokens{data.ai.estimatedCostUsd !== null ? ` · ≈ ${formatUsd(data.ai.estimatedCostUsd)}` : " · costo sin precio configurado"}
          </p>
          {data.ai.top.length === 0 ? (
            <p className="mt-4 text-sm text-ink-2">Ningún cliente ha usado IA este mes.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {data.ai.top.slice(0, 3).map((t) => (
                <li key={t.clinicId}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <Link href={`/super-admin/clientes/${encodeURIComponent(t.clinicId)}?tab=ia`} className="truncate text-ink hover:text-[#0e88ab]">
                      {t.name}
                    </Link>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {formatTokens(t.tokens)}
                      {t.pct !== null && ` · ${formatPct(t.pct)}`}
                    </span>
                  </div>
                  <div className="mt-1" aria-hidden="true">
                    <ProgressBar value={t.pct ?? (t.tokens / maxTop) * 100} tone={t.pct === null ? "slate" : aiBarTone(t.pct)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link href="/super-admin/consumo-ia" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline">
            Ver consumo por cliente <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Panel>
      </div>

      {action && <ClientActionHost action={action} onClose={() => setAction(null)} onDone={done} />}
    </div>
  );
}

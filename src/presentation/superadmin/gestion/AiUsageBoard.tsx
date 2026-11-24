"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, Coins, Cpu, Download, Users } from "lucide-react";
import type { AiQuotaRule, AiSettingsDto, AiUsageBoardDto } from "@/server/super-admin/gestion/dto";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import Select from "@/presentation/common/Select";
import { Badge, EmptyState, PageHeader, ProgressBar, StatTile } from "../SuperAdminPrimitives";
import { BarChart } from "../dashboard/charts";
import { api } from "../dashboard/format";
import { Field, RowMenu, btnGhost, btnPrimary } from "../dashboard/ui";
import ClientActionHost, { type ClientAction } from "./ClientActionHost";
import { RadioCard } from "./dialogs/DialogParts";
import { ErrorBox, LoadingRows, Panel, pageInputClass, tableHead, td, th, useApiData } from "./GestionUi";
import { AI_RULE_LABEL, aiBarTone, chileDate, chileToday, formatPct, formatTokens, formatUsd, periodLabel, shiftPeriod } from "./labels";

const RULE_OPTIONS: { value: AiQuotaRule; label: string; hint: string }[] = [
  {
    value: "AVISAR",
    label: "Avisar y seguir (recomendado)",
    hint: "Se marca el aviso en estas pantallas y la IA sigue funcionando. Es la regla por defecto.",
  },
  {
    value: "PAUSAR",
    label: "Pausar la IA",
    hint: "La IA del cliente se detiene al llegar al 100 % hasta el próximo ciclo o hasta ampliar su cuota. Solo afecta a clientes con cuota.",
  },
  {
    value: "COBRAR_EXCESO",
    label: "Marcar el exceso",
    hint: "La IA sigue funcionando y el exceso queda registrado como indicador. No se cobra nada automáticamente.",
  },
];

const CLIENT_STEP = 25;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Precio en USD por millon: "" = sin precio (null). Acepta coma decimal. */
function parsePrice(raw: string): number | null | "invalid" {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 10_000 ? n : "invalid";
}

function SettingsPanel({ settings, onSaved }: { settings: AiSettingsDto; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rule, setRule] = useState<AiQuotaRule>(settings.defaultRule);
  const [warn, setWarn] = useState(String(settings.warnThresholdPct));
  const [input, setInput] = useState(settings.inputUsdPerMillion === null ? "" : String(settings.inputUsdPerMillion));
  const [output, setOutput] = useState(settings.outputUsdPerMillion === null ? "" : String(settings.outputUsdPerMillion));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRule(settings.defaultRule);
    setWarn(String(settings.warnThresholdPct));
    setInput(settings.inputUsdPerMillion === null ? "" : String(settings.inputUsdPerMillion));
    setOutput(settings.outputUsdPerMillion === null ? "" : String(settings.outputUsdPerMillion));
  }, [settings]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const inP = parsePrice(input);
    const outP = parsePrice(output);
    const warnN = Number(warn);
    if (inP === "invalid" || outP === "invalid") return setError("Los precios deben ser números entre 0 y 10.000 (o quedar vacíos).");
    if (!Number.isInteger(warnN) || warnN < 50 || warnN > 99) return setError("El aviso debe ser un número entero entre 50 y 99.");

    const patch: Record<string, unknown> = {};
    if (rule !== settings.defaultRule) patch.defaultRule = rule;
    if (warnN !== settings.warnThresholdPct) patch.warnThresholdPct = warnN;
    if (inP !== settings.inputUsdPerMillion) patch.inputUsdPerMillion = inP;
    if (outP !== settings.outputUsdPerMillion) patch.outputUsdPerMillion = outP;
    if (Object.keys(patch).length === 0) return setError("No hay cambios que guardar.");

    if (patch.defaultRule === "PAUSAR") {
      const ok = await confirm({
        title: "¿Pausar la IA al llegar a la cuota?",
        message:
          "Los clientes que usen la regla global y tengan su cuota agotada dejarán de poder usar la IA (verán un aviso claro) hasta el próximo ciclo o hasta que amplíes su cuota. Los clientes sin cuota no se ven afectados.",
        confirmLabel: "Sí, pausar al llegar a la cuota",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await api<AiSettingsDto & { notice?: string }>("/api/super-admin/ai-usage/settings", { method: "PATCH", json: patch });
      toast({ message: `Configuración de IA guardada.${res.notice ? ` ${res.notice}` : ""}`, tone: "success" });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la configuración.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Qué pasa cuando un cliente llega a su cuota" description="Regla global. Cada cliente puede tener su propia regla desde «Ajustar cuota».">
      <form onSubmit={save} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">Regla al llegar a la cuota</legend>
          {RULE_OPTIONS.map((o) => (
            <RadioCard
              key={o.value}
              name="ai-default-rule"
              value={o.value}
              checked={rule === o.value}
              onChange={(v) => setRule(v as AiQuotaRule)}
              label={o.label}
              hint={o.hint}
            />
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Aviso desde (%)" hint="Entre 50 y 99.">
            <input className={pageInputClass} inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} />
          </Field>
          <Field label="Entrada (US$ por millón)" hint="Vacío = sin precio.">
            <input className={pageInputClass} inputMode="decimal" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Sin precio" />
          </Field>
          <Field label="Salida (US$ por millón)" hint="Vacío = sin precio.">
            <input className={pageInputClass} inputMode="decimal" value={output} onChange={(e) => setOutput(e.target.value)} placeholder="Sin precio" />
          </Field>
        </div>
        <p className="text-xs text-ink-2">
          Los precios son del proveedor de IA y sirven para estimar el costo. Cada llamada guarda el precio vigente: cambiarlo no recalcula el pasado.
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? "Guardando..." : "Guardar configuración"}
          </button>
        </div>
      </form>
    </Panel>
  );
}

// Consumo de IA (artboard 6): tokens por cliente, funcion y dia; costo estimado; cuotas y regla global.
export default function AiUsageBoard({ initialMonth }: { initialMonth: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useMemo(() => chileToday().period, []);
  const [month, setMonth] = useState(initialMonth ?? current);
  const [action, setAction] = useState<ClientAction | null>(null);
  const [showIdle, setShowIdle] = useState(false);
  const [limit, setLimit] = useState(CLIENT_STEP);
  const { data, error, loading, reload } = useApiData<AiUsageBoardDto>(`/api/super-admin/ai-usage?month=${month}`);

  useEffect(() => {
    router.replace(month === current ? pathname : `${pathname}?month=${month}`, { scroll: false });
  }, [month, current, pathname, router]);

  const months = useMemo(() => {
    const list = Array.from({ length: 12 }, (_, i) => shiftPeriod(current, -i));
    if (!list.includes(month)) list.push(month);
    return list.map((p) => ({ value: p, label: capitalize(periodLabel(p)) }));
  }, [current, month]);

  const done = useCallback(() => {
    setAction(null);
    reload();
  }, [reload]);

  const clients = useMemo(() => {
    if (!data) return [];
    return [...data.byClient].sort((a, b) => {
      const pa = a.pct ?? -1;
      const pb = b.pct ?? -1;
      if (pb !== pa) return pb - pa;
      return b.tokens - a.tokens;
    });
  }, [data]);
  const visibleClients = showIdle ? clients : clients.filter((c) => c.tokens > 0 || c.paused || c.blocking);
  const idleCount = clients.length - clients.filter((c) => c.tokens > 0 || c.paused || c.blocking).length;

  const header = (
    <PageHeader
      eyebrow="Gestión"
      title="Consumo de IA"
      description="Cuántos tokens gasta cada cliente, en qué función y cuánto te cuesta. Se mide en cada llamada a la IA."
      actions={
        <>
          <div className="w-44">
            <Select className="!border-line !bg-white" ariaLabel="Mes" value={month} onChange={(v) => { setMonth(v); setLimit(CLIENT_STEP); }} options={months} />
          </div>
          <a href={`/api/super-admin/ai-usage?month=${month}&format=csv`} className={btnGhost} download>
            <Download className="h-4 w-4" />
            Exportar CSV
          </a>
        </>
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
          <LoadingRows rows={6} label="Cargando consumo de IA" />
        </div>
      </div>
    );
  }

  const k = data.kpis;
  const warn = data.settings.warnThresholdPct;
  const delta = k.tokensPrevMonth > 0 ? Math.round(((k.tokens - k.tokensPrevMonth) / k.tokensPrevMonth) * 1000) / 10 : null;
  const prevLabel = periodLabel(shiftPeriod(data.month, -1)).replace(/ \d{4}$/, "");
  const noPrices = data.settings.inputUsdPerMillion === null && data.settings.outputUsdPerMillion === null;
  // En el mes en curso el rango llega hasta hoy (los dias que faltan aun no tienen consumo).
  const lastDay =
    data.month === current ? chileToday().date.slice(8, 10) : data.byDay.length ? data.byDay[data.byDay.length - 1].date.slice(8, 10) : null;
  const hasDaily = data.byDay.some((d) => d.tokens > 0);

  return (
    <div className={`space-y-5 transition-opacity ${loading ? "opacity-70" : ""}`} aria-busy={loading}>
      {header}

      <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label={data.month === current ? "Tokens este mes" : `Tokens de ${periodLabel(data.month)}`}
          value={formatTokens(k.tokens)}
          sub={delta === null ? "Sin uso el mes anterior" : `${delta > 0 ? "+" : ""}${delta.toLocaleString("es-CL")} % respecto a ${prevLabel}`}
          icon={Cpu}
          tone="teal"
        />
        <StatTile
          label="Costo estimado"
          value={formatUsd(k.estimatedCostUsd)}
          sub={noPrices ? "Configura los precios abajo para estimarlo" : "Lo que te cobra el proveedor de IA"}
          icon={Coins}
          tone="cyan"
        />
        <StatTile
          label={`Clientes sobre el ${warn} % de su cuota`}
          value={k.clientsOverWarn}
          sub={`${k.clientsOver95} sobre el 95 %`}
          icon={AlertTriangle}
          tone={k.clientsOver95 > 0 ? "rose" : k.clientsOverWarn > 0 ? "amber" : "slate"}
        />
        <StatTile
          label="Costo medio por cliente"
          value={formatUsd(k.avgCostPerClientUsd)}
          sub={`Entre ${k.clientsWithUsage} ${k.clientsWithUsage === 1 ? "cliente" : "clientes"} con uso`}
          icon={Users}
          tone="slate"
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel
          title="Tokens por día"
          description={lastDay ? `1 al ${Number(lastDay)} de ${periodLabel(data.month).replace(/ \d{4}$/, "")}` : undefined}
          className="xl:col-span-2"
        >
          {hasDaily ? (
            <>
              <BarChart
                hideLegend
                ariaLabel={`Tokens de IA por día en ${periodLabel(data.month)}. Total ${formatTokens(k.tokens)}.`}
                points={data.byDay.map((d) => {
                  const day = Number(d.date.slice(8, 10));
                  return {
                    label: day === 1 || day % 5 === 0 ? String(day) : "",
                    tooltipLabel: `${chileDate(`${d.date}T12:00:00-03:00`)}${d.weekend ? " (fin de semana)" : ""}`,
                    values: { tokens: d.tokens },
                  };
                })}
                series={[{ key: "tokens", label: "Tokens", color: "#0e88ab", format: (v) => formatTokens(v) }]}
                yFormat={(v) => formatTokens(v)}
                barColor={(_, i) => (data.byDay[i]?.weekend ? "#9fd6e2" : undefined)}
              />
              <p className="mt-2 text-xs text-ink-2">Las barras claras son fines de semana.</p>
            </>
          ) : (
            <EmptyState title="Sin uso de IA en este mes">Cuando los clientes usen funciones de IA, el consumo diario aparecerá aquí.</EmptyState>
          )}
        </Panel>

        <Panel title="Por función de IA">
          {data.byFeature.length === 0 ? (
            <p className="text-sm text-ink-2">Sin uso en este mes.</p>
          ) : (
            <ul className="space-y-3">
              {data.byFeature.map((f) => (
                <li key={f.feature}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-ink">{f.label}</span>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {formatTokens(f.tokens)} · {formatPct(f.pct)}
                    </span>
                  </div>
                  <div className="mt-1" aria-hidden="true">
                    <ProgressBar value={f.pct} tone="teal" />
                  </div>
                  {f.estimatedCostUsd !== null && <p className="mt-0.5 text-xs text-ink-2">{formatUsd(f.estimatedCostUsd)}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title="Consumo por cliente"
        description="Ordenado de mayor a menor uso de la cuota"
        actions={
          idleCount > 0 ? (
            <button type="button" className={btnGhost} aria-pressed={showIdle} onClick={() => setShowIdle((v) => !v)}>
              {showIdle ? "Ocultar clientes sin uso" : `Mostrar ${idleCount} sin uso`}
            </button>
          ) : undefined
        }
      >
        {visibleClients.length === 0 ? (
          <EmptyState title="Ningún cliente usó IA en este mes" />
        ) : (
          <>
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <caption className="sr-only">Consumo de IA por cliente en {periodLabel(data.month)}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>Cliente</th>
                    <th scope="col" className={th}>Plan</th>
                    <th scope="col" className={`${th} text-right`}>Tokens</th>
                    <th scope="col" className={th}>Cuota usada</th>
                    <th scope="col" className={`${th} text-right`}>Costo estimado</th>
                    <th scope="col" className={th}>Función principal</th>
                    <th scope="col" className={`${th} text-right`}>Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visibleClients.slice(0, limit).map((c) => {
                    const clinic = { id: c.clinicId, name: c.name };
                    const hot = c.blocking || c.paused || (c.pct !== null && c.pct >= warn);
                    return (
                      <tr key={c.clinicId} className="transition hover:bg-surface-2/60">
                        <td className={td}>
                          <Link
                            href={`/super-admin/clientes/${encodeURIComponent(c.clinicId)}?tab=ia`}
                            className="font-semibold text-ink hover:text-[#0e88ab] focus:outline-none focus-visible:underline"
                          >
                            {c.name}
                          </Link>
                          <p className="text-xs text-ink-2">
                            Regla: {AI_RULE_LABEL[c.rule]}
                          </p>
                        </td>
                        <td className={td}>{c.plan ?? <span className="text-ink-3">Sin plan</span>}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatTokens(c.tokens)}</td>
                        <td className={td}>
                          {c.quota === null ? (
                            <span className="text-xs text-ink-3">Sin cuota</span>
                          ) : (
                            <div className="min-w-[120px]">
                              <p className="text-sm tabular-nums text-ink">
                                {formatPct(c.pct)} <span className="text-xs text-ink-2">de {formatTokens(c.quota)}</span>
                              </p>
                              <div className="mt-1" aria-hidden="true">
                                <ProgressBar value={c.pct ?? 0} tone={aiBarTone(c.pct, warn)} />
                              </div>
                              {c.rule === "COBRAR_EXCESO" && c.tokens > c.quota && (
                                <p className="mt-0.5 text-xs font-semibold text-warning">Exceso: {formatTokens(c.tokens - c.quota)}</p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className={`${td} text-right tabular-nums`}>{formatUsd(c.estimatedCostUsd)}</td>
                        <td className={td}>{c.mainFeature ?? <span className="text-ink-3">—</span>}</td>
                        <td className={td}>
                          <div className="flex items-center justify-end gap-1">
                            {c.paused ? (
                              <Badge tone="rose">IA pausada</Badge>
                            ) : c.blocking ? (
                              <Badge tone="amber">Cuota agotada</Badge>
                            ) : null}
                            {hot ? (
                              <button
                                type="button"
                                onClick={() => setAction({ kind: "ai", clinic })}
                                className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-[#0e88ab] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0b7897] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                              >
                                Ajustar cuota
                              </button>
                            ) : (
                              <Link
                                href={`/super-admin/clientes/${encodeURIComponent(c.clinicId)}?tab=ia`}
                                className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                              >
                                Ver detalle
                              </Link>
                            )}
                            <RowMenu
                              label={`Más acciones de IA de ${c.name}`}
                              items={[
                                { label: "Ver detalle", hidden: !hot, onClick: () => router.push(`/super-admin/clientes/${encodeURIComponent(c.clinicId)}?tab=ia`) },
                                { label: "Ajustar cuota, regla o pausa", hidden: hot, onClick: () => setAction({ kind: "ai", clinic }) },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visibleClients.length > limit && (
              <button type="button" className={`${btnGhost} mt-3`} onClick={() => setLimit((l) => l + CLIENT_STEP)}>
                Mostrar más ({visibleClients.length - limit} restantes)
              </button>
            )}
          </>
        )}
      </Panel>

      <SettingsPanel settings={data.settings} onSaved={reload} />

      <p className="text-xs text-ink-3">
        Los costos son estimados a partir del precio configurado del modelo. Las llamadas simuladas (entorno de pruebas) no cuentan para la cuota ni el costo.
      </p>

      {action && <ClientActionHost action={action} onClose={() => setAction(null)} onDone={done} />}
    </div>
  );
}

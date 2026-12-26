"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, CalendarDays, Check, DoorOpen, MapPin, Phone, Stethoscope, Trophy, UserPlus, UsersRound, Wallet, Clock } from "lucide-react";
import { Badge, Button, Card, CardHeader, Chip, ErrorState, SERVER_ERROR_TEXT, KpiCard, Skeleton, formatCLP, cn } from "@/presentation/ui";
import { METRICS, changePct, type BranchKpis, type MetricKey } from "@/lib/sucursales/compare";
import type { SucursalesData } from "@/server/sucursales/SucursalesService";

type Periodo = "semana" | "mes" | "trimestre";
const PERIODOS: { key: Periodo; label: string; prev: string }[] = [
  { key: "semana", label: "Últimos 7 días", prev: "vs 7 días anteriores" },
  { key: "mes", label: "Últimos 30 días", prev: "vs 30 días anteriores" },
  { key: "trimestre", label: "Últimos 90 días", prev: "vs 90 días anteriores" },
];

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (n: number) => `${n}%`;

function formatMetric(kind: "clp" | "count" | "pct", value: number | null) {
  if (value === null) return "—";
  return kind === "clp" ? formatCLP(value) : kind === "pct" ? pct(value) : value.toLocaleString("es-CL");
}

/** Cambio contra el período anterior; en tasas (porcentajes) se muestran puntos, no porcentaje de porcentaje. */
function Delta({ kind, value, previous, lowerIsBetter }: { kind: "clp" | "count" | "pct"; value: number | null; previous: number | null; lowerIsBetter?: boolean }) {
  if (value === null || previous === null) return null;
  const diff = kind === "pct" ? value - previous : changePct(value, previous);
  if (diff === null || diff === 0) return <span className="text-[11.5px] text-ink-3">sin cambio</span>;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[11.5px] font-semibold", good ? "text-success" : "text-danger")}>
      <Icon className="h-3 w-3" aria-hidden />
      {Math.abs(diff)}
      {kind === "pct" ? " puntos" : " %"}
    </span>
  );
}

/**
 * Gestión de sucursales: todas las sedes del Administrador juntas. Compara los indicadores de Reportes,
 * avisa lo que conviene mirar, muestra quién trabaja en cada sede y permite cambiar de sede.
 */
export default function Sucursales() {
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [data, setData] = useState<SucursalesData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [going, setGoing] = useState<string | null>(null);

  // Se distingue un problema nuestro de uno de conexión: el mensaje no culpa al internet de la clínica.
  const [serverError, setServerError] = useState(false);

  const load = useCallback(async (p: Periodo) => {
    setStatus("loading");
    setServerError(false);
    try {
      const res = await fetch(`/api/sucursales?periodo=${p}`, { cache: "no-store" });
      if (res.status >= 500) setServerError(true);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setData(json.data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load(periodo);
  }, [periodo, load]);

  /** Cambia la sede activa y abre la pantalla pedida (Inicio o los datos de la sede). */
  const goTo = async (clinicId: string, path: string) => {
    setGoing(clinicId + path);
    try {
      await fetch("/api/clinics/select", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clinicId }) });
    } finally {
      window.location.assign(path);
    }
  };

  const cmp = PERIODOS.find((p) => p.key === periodo)!.prev;
  const many = (data?.rows.length ?? 0) > 1;
  const nameOf = (id: string) => data?.rows.find((r) => r.clinicId === id)?.name ?? "";

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Sucursales</h1>
          <p className="mt-3 max-w-[680px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {many && data?.current && data.previous
              ? `Del ${shortDate(data.current.from)} al ${shortDate(data.current.to)}, comparado con el ${shortDate(data.previous.from)} al ${shortDate(data.previous.to)}.`
              : "Cómo va cada una de tus sedes, quién trabaja en cada una y cuál conviene mirar."}
          </p>
        </div>
        <div className={cn("flex flex-wrap gap-2", !many && "hidden")} role="group" aria-label="Período">
          {PERIODOS.map((x) => (
            <Chip key={x.key} label={x.label} selected={periodo === x.key} onClick={() => setPeriodo(x.key)} />
          ))}
        </div>
      </header>

      {status === "error" ? (
        <Card>
          <ErrorState title="No pudimos cargar tus sucursales" description={serverError ? SERVER_ERROR_TEXT : undefined} onRetry={() => void load(periodo)} />
        </Card>
      ) : status === "loading" || !data ? (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[124px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-[240px] rounded-2xl" />
        </div>
      ) : (
        <>
          {data.alerts.length > 0 && (
            <Card>
              <CardHeader title="Para mirar" description="Lo que cambió más de lo normal en el período." />
              <ul className="mt-3 grid gap-2">
                {data.alerts.map((a, i) => (
                  <li key={i} className={cn("flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[14px]", a.tone === "danger" ? "bg-danger/10 text-ink" : "bg-warning/10 text-ink")}>
                    <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", a.tone === "danger" ? "text-danger" : "text-warning")} aria-hidden />
                    <span>
                      <b>{a.name}:</b> {a.text}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {many && (
            <section aria-label="Todas tus sedes" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard highlight label={`Quedó · ${data.rows.length} sedes`} value={data.totals.net} previous={data.totalsPrev.net} format={formatCLP} comparisonLabel={cmp} icon={Wallet} />
              <KpiCard label="Atenciones" value={data.totals.completed} previous={data.totalsPrev.completed} comparisonLabel={cmp} icon={Stethoscope} />
              <KpiCard label="Inasistencia" value={data.totals.noShowRate} previous={data.totalsPrev.noShowRate} format={pct} lowerIsBetter comparisonLabel={cmp} icon={CalendarDays} />
              <KpiCard label="Pacientes nuevos" value={data.totals.newPatients} previous={data.totalsPrev.newPatients} comparisonLabel={cmp} icon={UserPlus} />
            </section>
          )}

          {many && (
            <Card>
              <CardHeader title="Comparación" description="Los mismos indicadores de Reportes, sede por sede. El trofeo marca a la mejor en cada uno." />
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[14px]">
                  <thead>
                    <tr className="text-left text-[12px] uppercase tracking-wide text-ink-3">
                      <th className="py-2 pr-3 font-semibold">Sede</th>
                      {METRICS.map((m) => (
                        <th key={m.key} className="px-3 py-2 text-right font-semibold">
                          {m.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.clinicId} className="border-t border-line">
                        <td className="border-t border-line py-3 pr-3 font-semibold text-ink">{r.name}</td>
                        {METRICS.map((m) => {
                          const leader = data.leaders[m.key as MetricKey] === r.clinicId;
                          return (
                            <td key={m.key} className="border-t border-line px-3 py-3 text-right align-top">
                              <div className={cn("inline-flex items-center gap-1 font-semibold tabular-nums", leader ? "text-accent-strong" : "text-ink")}>
                                {leader && <Trophy className="h-3.5 w-3.5" aria-label="Mejor sede en este indicador" />}
                                {formatMetric(m.kind, r.kpis[m.key as keyof BranchKpis] as number | null)}
                              </div>
                              <div>
                                <Delta kind={m.kind} value={r.kpis[m.key as keyof BranchKpis] as number | null} previous={r.prev[m.key as keyof BranchKpis] as number | null} lowerIsBetter={m.lowerIsBetter} />
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <section aria-label="Tus sedes" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.cards.map((c) => {
              const row = data.rows.find((r) => r.clinicId === c.clinicId);
              return (
                <Card key={c.clinicId} className="flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-strong">
                      <Building2 className="h-5 w-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-display text-[18px] font-bold text-ink">{c.name}</h2>
                      <p className="text-[13px] text-ink-2">{c.city}</p>
                    </div>
                    {c.active && <Badge tone="accent">Sede actual</Badge>}
                  </div>
                  <ul className="grid gap-1 text-[13.5px] text-ink-2">
                    <li className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {c.address || <span className="text-ink-3">Sin dirección registrada</span>}
                    </li>
                    <li className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {c.phone || <span className="text-ink-3">Sin teléfono registrado</span>}
                    </li>
                    <li className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {c.hours ?? <span className="text-ink-3">Sin horario registrado</span>}
                    </li>
                  </ul>
                  <dl className="grid grid-cols-2 gap-2 text-[13px]">
                    {[
                      { icon: UsersRound, label: "Equipo", value: c.team },
                      { icon: DoorOpen, label: "Boxes", value: c.boxes },
                      { icon: UserPlus, label: "Pacientes", value: c.patients },
                      { icon: CalendarDays, label: "Citas en 7 días", value: c.upcoming7d },
                    ].map((s) => (
                      <div key={s.label} className="rounded-xl bg-surface-2 px-3 py-2">
                        <dt className="flex items-center gap-1.5 text-ink-3">
                          <s.icon className="h-3.5 w-3.5" aria-hidden />
                          {s.label}
                        </dt>
                        <dd className="font-display text-[18px] font-bold tabular-nums text-ink">{s.value.toLocaleString("es-CL")}</dd>
                      </div>
                    ))}
                  </dl>
                  {!many && row && (
                    <p className="text-[13px] text-ink-2">
                      Quedaron {formatCLP(row.kpis.net)} y hubo {row.kpis.completed} atenciones en el período.
                    </p>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2">
                    {!c.active && (
                      <Button size="sm" onClick={() => void goTo(c.clinicId, "/inicio")} disabled={going !== null}>
                        {going === c.clinicId + "/inicio" ? "Cambiando…" : "Ir a esta sede"}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => void (c.active ? window.location.assign("/configuracion/personalizacion") : goTo(c.clinicId, "/configuracion/personalizacion"))} disabled={going !== null}>
                      Editar datos
                    </Button>
                  </div>
                </Card>
              );
            })}
          </section>

          {many ? (
            <Card>
              <CardHeader
                title="Quién trabaja en cada sede"
                description="Personas con acceso activo. Para dar o quitar acceso a una sede, entra a esa sede y abre Equipo."
                action={
                  <Link href="/equipo" className="text-[13.5px] font-semibold text-accent-strong hover:underline">
                    Abrir Equipo
                  </Link>
                }
              />
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[520px] border-separate border-spacing-0 text-[14px]">
                  <thead>
                    <tr className="text-left text-[12px] uppercase tracking-wide text-ink-3">
                      <th className="py-2 pr-3 font-semibold">Persona</th>
                      {data.rows.map((r) => (
                        <th key={r.clinicId} className="px-3 py-2 text-center font-semibold">
                          {r.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.team.map((p) => (
                      <tr key={p.userId}>
                        <td className="border-t border-line py-2.5 pr-3">
                          <div className="font-semibold text-ink">{p.name}</div>
                          <div className="text-[12.5px] text-ink-3">{p.role}</div>
                        </td>
                        {data.rows.map((r) => {
                          const on = p.clinicIds.includes(r.clinicId);
                          return (
                            <td key={r.clinicId} className="border-t border-line px-3 py-2.5 text-center">
                              {on ? (
                                <Check className="mx-auto h-4 w-4 text-success" aria-label={`Trabaja en ${nameOf(r.clinicId)}`} />
                              ) : (
                                <span className="text-ink-3" aria-label={`No trabaja en ${nameOf(r.clinicId)}`}>
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <Card>
              <CardHeader
                title="Agregar otra sede"
                description="Escríbele a soporte de Zensya con el nombre y la dirección de la sede, y la dejamos lista. Desde ese día aquí verás la comparación entre tus sedes y quién trabaja en cada una."
              />
            </Card>
          )}
        </>
      )}
    </div>
  );
}

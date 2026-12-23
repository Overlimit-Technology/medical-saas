"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, CalendarX2, CircleSlash, DoorOpen, Receipt, Repeat, Sparkles, Stethoscope, UserCheck, UserPlus, Wallet } from "lucide-react";
import { reportInsights, type Insight } from "@/lib/reportes/reportInsights";
import { Card, CardHeader, Chip, EmptyState, ErrorState, SERVER_ERROR_TEXT, KpiCard, Skeleton, formatCLP } from "@/presentation/ui";
import type { ReportesData } from "@/server/reportes/ReportesService";

type Periodo = "semana" | "mes" | "trimestre";
const PERIODOS: { key: Periodo; label: string; prev: string }[] = [
  { key: "semana", label: "Últimos 7 días", prev: "vs 7 días anteriores" },
  { key: "mes", label: "Últimos 30 días", prev: "vs 30 días anteriores" },
  { key: "trimestre", label: "Últimos 90 días", prev: "vs 90 días anteriores" },
];

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (n: number) => `${n}%`;

/**
 * Reportes del Administrador (sesión 6): ingresos, atenciones, inasistencias, cancelaciones,
 * ocupación de boxes y pacientes nuevos, cada uno comparado con el período anterior del mismo largo.
 */
export default function Reportes() {
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [data, setData] = useState<ReportesData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");

  // Se distingue un problema nuestro de uno de conexión: el mensaje no culpa al internet de la clínica.
  const [serverError, setServerError] = useState(false);

  const load = useCallback(async (p: Periodo) => {
    setStatus("loading");
    setServerError(false);
    try {
      const res = await fetch(`/api/reportes?periodo=${p}`, { cache: "no-store" });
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

  const cmp = PERIODOS.find((p) => p.key === periodo)!.prev;
  const k = data?.kpis;
  const p = data?.prev;
  const maxDoctor = Math.max(1, ...(data?.byDoctor.map((d) => Math.max(d.completed, d.completedPrev)) ?? [1]));

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Reportes</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {data ? `Del ${shortDate(data.current.from)} al ${shortDate(data.current.to)}, comparado con el ${shortDate(data.previous.from)} al ${shortDate(data.previous.to)}.` : "Cómo va la sede comparado con el período anterior."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/reportes/convenios" className="inline-flex h-9 items-center rounded-full border border-line bg-white/70 px-3.5 text-[13px] font-medium text-ink hover:border-accent">Convenios</a>
          <a href="/caja/gastos" className="inline-flex h-9 items-center rounded-full border border-line bg-white/70 px-3.5 text-[13px] font-medium text-ink hover:border-accent">Gastos</a>
          <a href="/caja/flujo" className="inline-flex h-9 items-center rounded-full border border-line bg-white/70 px-3.5 text-[13px] font-medium text-ink hover:border-accent">Entradas y salidas</a>
          <a href={`/api/reportes/excel?periodo=${periodo}`} download className="inline-flex h-9 items-center rounded-full border border-accent bg-white/70 px-3.5 text-[13px] font-medium text-accent-strong hover:bg-accent hover:text-on-accent">Descargar Excel</a>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Período">
          {PERIODOS.map((x) => (
            <Chip key={x.key} label={x.label} selected={periodo === x.key} onClick={() => setPeriodo(x.key)} />
          ))}
        </div>
      </header>

      {status === "error" ? (
        <Card><ErrorState title="No pudimos calcular los reportes" description={serverError ? SERVER_ERROR_TEXT : undefined} onRetry={() => void load(periodo)} /></Card>
      ) : status === "loading" || !k || !p || !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard highlight label="Ingresos (neto de egresos)" value={k.net} previous={p.net} format={formatCLP} comparisonLabel={cmp} icon={Wallet} />
            <KpiCard label="Atenciones realizadas" value={k.completed} previous={p.completed} comparisonLabel={cmp} icon={Stethoscope} />
            <KpiCard label="Ocupación de boxes" value={k.occupancy} previous={p.occupancy} format={pct} comparisonLabel={cmp} icon={DoorOpen} />
            <KpiCard label="Inasistencias" value={k.noShow} previous={p.noShow} lowerIsBetter comparisonLabel={cmp} icon={CalendarX2} />
            <KpiCard label="Cancelaciones" value={k.cancelled} previous={p.cancelled} lowerIsBetter comparisonLabel={cmp} icon={CircleSlash} />
            <KpiCard label="Pacientes nuevos" value={k.newPatients} previous={p.newPatients} comparisonLabel={cmp} icon={UserPlus} />
            <KpiCard label="Ticket promedio por atención" value={k.avgTicket} previous={p.avgTicket} format={formatCLP} comparisonLabel={cmp} icon={Receipt} />
            <KpiCard label="Recurrencia (ya se había atendido)" value={k.recurrence} previous={p.recurrence} format={pct} comparisonLabel={cmp} icon={Repeat} />
            <KpiCard label="Retención (volvió del período anterior)" value={k.retention} previous={p.retention} format={pct} comparisonLabel={cmp} icon={UserCheck} />
          </div>

          <ReportReading key={periodo} periodo={periodo} data={data} />

          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <Card>
              <CardHeader title="Atenciones por profesional" description="Barra gruesa: este período. Barra fina: el período anterior." />
              {data.byDoctor.length === 0 ? (
                <EmptyState compact icon={BarChart3} title="Sin atenciones en estos períodos" />
              ) : (
                <ul className="mt-4 flex flex-col gap-4">
                  {data.byDoctor.map((d) => (
                    <li key={d.doctorId}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate font-medium text-ink">{d.name}</span>
                        <span className="shrink-0 tabular-nums text-ink">
                          <strong>{d.completed}</strong> <span className="text-ink-3">(antes {d.completedPrev})</span>
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-col gap-1" aria-hidden>
                        <div className="h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-accent transition-[width] duration-slow" style={{ width: `${(d.completed / maxDoctor) * 100}%` }} /></div>
                        <div className="h-1 rounded-full bg-surface-2"><div className="h-1 rounded-full bg-ink-3/50" style={{ width: `${(d.completedPrev / maxDoctor) * 100}%` }} /></div>
                      </div>
                      <p className="mt-1 text-xs text-ink-3">{d.noShow} no vinieron · {d.cancelled} canceladas</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardHeader title="Detalle del período" />
              <dl className="mt-3 grid gap-3 text-sm">
                {[
                  ["Cobrado", formatCLP(k.income), formatCLP(p.income)],
                  ["Egresos", formatCLP(k.expense), formatCLP(p.expense)],
                  ["Tasa de inasistencia", k.noShowRate === null ? "—" : `${k.noShowRate}%`, p.noShowRate === null ? "—" : `${p.noShowRate}%`],
                  ["Boxes activos", String(data.boxes), ""],
                ].map(([label, now, before]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 border-b border-line pb-2 last:border-0">
                    <dt className="text-ink-2">{label}</dt>
                    <dd className="text-right">
                      <span className="font-semibold tabular-nums text-ink">{now}</span>
                      {before ? <span className="block text-xs text-ink-3">antes {before}</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs text-ink-3">Ocupación: minutos agendados sobre boxes activos × horario de la sede, sin contar domingos.</p>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Reservas online por campaña"
              description="Reservas hechas en el período desde un enlace con campaña (?c=nombre) o con utm_source / utm_campaign, y en qué terminaron."
            />
            {data.byCampaign?.length ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-ink-3">
                      <th className="py-2 pr-3 font-semibold">Campaña</th>
                      <th className="py-2 pr-3 font-semibold">Canal</th>
                      <th className="py-2 pr-3 text-right font-semibold">Reservas</th>
                      <th className="py-2 pr-3 text-right font-semibold">Atendidas</th>
                      <th className="py-2 pr-3 text-right font-semibold">Inasistencias</th>
                      <th className="py-2 pr-3 text-right font-semibold">Canceladas</th>
                      <th className="py-2 text-right font-semibold">Pacientes nuevos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byCampaign.map((c) => (
                      <tr key={c.key} className="border-b border-line/60 last:border-0">
                        <td className="max-w-[220px] truncate py-2 pr-3 font-medium text-ink">{c.campaign}</td>
                        <td className="max-w-[180px] truncate py-2 pr-3 text-ink-2">{c.channel}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-ink">
                          <strong>{c.booked}</strong> <span className="text-xs text-ink-3">(antes {c.bookedPrev})</span>
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{c.completed}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{c.noShow}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{c.cancelled}</td>
                        <td className="py-2 text-right tabular-nums">{c.newPatients}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-xs text-ink-3">«Pacientes nuevos»: no tenían ninguna cita antes del período; cada uno cuenta en la primera campaña por la que reservó. «Antes»: reservas de esa campaña en el período anterior.</p>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-line px-4 py-5 text-sm text-ink-2">
                Aún no hay reservas con campaña en este período. Para medir una campaña, comparte el enlace de reserva online con <code className="rounded bg-surface-2 px-1">?c=nombre</code> al final (por ejemplo <code className="rounded bg-surface-2 px-1">?c=instagram-octubre</code>) o con los parámetros <code className="rounded bg-surface-2 px-1">utm_source</code> y <code className="rounded bg-surface-2 px-1">utm_campaign</code> de tus anuncios.
              </p>
            )}
          </Card>

          {data.byResource?.length ? (
            <Card>
              <CardHeader title="Ocupación por recurso" description="Boxes, salas y equipos: minutos reservados en el período sobre el horario de la sede (sin domingos)." />
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {data.byResource.map((r) => (
                  <li key={r.id}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate font-medium text-ink">
                        {r.name} <span className="font-normal text-ink-3">· {r.kind === "BOX" ? "Box" : r.kind === "ROOM" ? "Sala" : "Equipo"}{r.status === "MAINTENANCE" ? " · en mantención" : ""}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-ink"><strong>{r.occupancy === null ? "—" : `${r.occupancy}%`}</strong> <span className="text-ink-3">({r.appointments} citas)</span></span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-surface-2" aria-hidden>
                      <div className="h-2 rounded-full bg-accent transition-[width] duration-slow" style={{ width: `${r.occupancy ?? 0}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

const TONE: Record<Insight["tone"], string> = {
  warn: "border-amber-200 bg-amber-50/70",
  good: "border-emerald-200 bg-emerald-50/70",
  info: "border-line bg-white/70",
};

/** F-066 · Lectura del período: reglas al tiro y, a pedido, el resumen de la IA (solo cifras agregadas). */
function ReportReading({ periodo, data }: { periodo: Periodo; data: ReportesData }) {
  const [ai, setAi] = useState<{ summary: string | null; answer: string | null; insights: Insight[]; source: "ai" | "rules"; simulated: boolean } | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const insights = ai?.insights ?? reportInsights(data);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reportes/ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ periodo, question: question.trim() || null }) });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo leer el período.");
      setAi(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo leer el período.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Lectura del período" description="Lo que más cambió y qué conviene revisar. Solo se usan cifras de la sede, nunca datos de pacientes." />
      {ai?.summary ? <p className="mt-3 text-[14.5px] leading-relaxed text-ink">{ai.summary}</p> : null}
      {ai?.answer ? <p className="mt-2 rounded-xl bg-accent-mist p-3 text-[14px] leading-relaxed text-ink"><b>Respuesta:</b> {ai.answer}</p> : null}
      {insights.length ? (
        <ul className="mt-4 grid gap-2 md:grid-cols-2">
          {insights.map((x, i) => (
            <li key={i} className={`rounded-xl border p-3 ${TONE[x.tone]}`}>
              <p className="text-[14px] font-semibold text-ink">{x.title}</p>
              <p className="text-[13px] leading-relaxed text-ink-2">{x.detail}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[13.5px] text-ink-2">Nada fuera de lo normal: las cifras se movieron menos de lo que vale la pena destacar.</p>
      )}
      <form
        className="mt-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <label className="sr-only" htmlFor="report-question">Pregunta sobre el período</label>
        <input
          id="report-question"
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Pregunta algo (opcional): ¿por qué bajaron los ingresos?"
          className="h-10 min-w-[240px] flex-1 rounded-full border border-line bg-white px-4 text-[14px] text-ink outline-none focus:border-accent"
        />
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-[13.5px] font-semibold text-on-accent transition hover:brightness-95 disabled:opacity-60">
          <Sparkles className="h-4 w-4" aria-hidden /> {busy ? "Leyendo…" : "Explicar con IA"}
        </button>
      </form>
      {ai?.source === "rules" && ai.simulated ? <p className="mt-2 text-[12.5px] text-amber-700">La IA no está configurada en el servidor: se muestra la lectura por reglas.</p> : null}
      {error ? <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p> : null}
    </Card>
  );
}


"use client";

/**
 * Reportes del CRM (D-184), con el diseño de Interesados:
 * - Embudo: valor, pronóstico, días promedio hasta ganar, tabla por etapa (cantidad, valor, días en la
 *   etapa, % que pasa a la siguiente) y oportunidades en riesgo.
 * - Audiencia: crecimiento semanal de interesados y pacientes, consentimientos, bajas y tamaño de las listas.
 * - Llamadas: total, tasa de contacto, resultados, por persona y por día.
 */
import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Loader2 } from "lucide-react";
import type { Lead } from "@/domain/leads/entities/Lead";
import type { LeadPipeline, PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { daysInStage, lastTouchAt, money, stageEnteredAt, stageKindOf, stageProbabilities } from "@/presentation/interesados/leadInsights";
import { CrmHeader, Section, Segmented } from "../ui";

type Calls = {
  total: number;
  connected: number;
  contacts: number;
  byOutcome: Array<{ key: string; label: string; count: number }>;
  byAgent: Array<{ name: string; total: number; connected: number }>;
  byDay: Array<{ day: string; total: number; connected: number }>;
};
type Audience = {
  totals: { contacts: number; consent: number; optOut: number; unknown: number; withEmail: number };
  weeks: Array<{ week: string; leads: number; patients: number; consents: number; optOuts: number }>;
  lists: Array<{ name: string; count: number; saved: boolean }>;
};
type Tab = "embudo" | "audiencia" | "llamadas";
const DAY = 86_400_000;
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });

function Kpis({ items }: { items: Array<[string, React.ReactNode, string?]> }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-slate-200/70 bg-slate-200/70 md:grid-cols-4">
      {items.map(([label, value, hint], i) => (
        <div key={label} className="zs-row-in bg-white px-4 py-3.5" style={{ "--k": i } as CSSProperties}>
          <p className="text-[13px] text-slate-600">{label}</p>
          <p className="mt-1 font-display text-[24px] font-bold leading-none text-slate-900">{value}</p>
          {hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

function Bars({ data, label }: { data: Array<{ key: string; a: number; b?: number; title: string }>; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.a));
  return (
    <>
      <div className="flex h-36 items-end gap-1" role="img" aria-label={label}>
        {data.map((d, i) => (
          <span key={d.key} className="group relative flex h-full flex-1 flex-col justify-end">
            <span className="zs-col-grow relative block w-full overflow-hidden rounded-t-[4px] bg-accent/35" style={{ height: `${d.a ? Math.max(5, (d.a / max) * 100) : 2}%`, animationDelay: `${i * 18}ms` }}>
              {d.b ? <span className="absolute inset-x-0 bottom-0 block bg-accent" style={{ height: `${(d.b / Math.max(1, d.a)) * 100}%` }} /> : null}
            </span>
            <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-1.5 py-0.5 text-xs text-white group-hover:block">{d.title}</span>
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-slate-400">
        <span>{data[0]?.key ? shortDay(data[0].key) : ""}</span>
        <span>{data.at(-1)?.key ? shortDay(data.at(-1)!.key) : ""}</span>
      </div>
    </>
  );
}

export default function Reportes({ calls, audience }: { calls: Calls; audience: Audience }) {
  const [tab, setTab] = useState<Tab>("embudo");
  return (
    <div className="flex flex-col gap-4">
      <CrmHeader
        title="Reportes"
        line={
          <>
            <b className="font-semibold text-slate-800">
              <Odometer value={audience.totals.contacts} />
            </b>{" "}
            contactos · <b className="font-semibold text-slate-800">{audience.totals.consent}</b> aceptan recibir mensajes · <b className="font-semibold text-slate-800">{calls.total}</b> llamadas en 30 días
          </>
        }
      />
      <Segmented label="Reporte" value={tab} onChange={setTab} items={[{ id: "embudo", label: "Interesados" }, { id: "audiencia", label: "Contactos" }, { id: "llamadas", label: "Llamadas" }]} />
      <div key={tab} className="zs-in">
        {tab === "embudo" ? <Pipeline /> : null}
        {tab === "audiencia" ? <AudienceTab a={audience} /> : null}
        {tab === "llamadas" ? <CallsTab c={calls} /> : null}
      </div>
    </div>
  );
}

// ─── Embudo ──────────────────────────────────────────────────────────────────
function Pipeline() {
  const [data, setData] = useState<{ pipelines: LeadPipeline[]; columns: PipelineColumn[]; leads: Lead[] } | null>(null);
  const [pipelineId, setPipelineId] = useState<string>("");
  useEffect(() => {
    fetch("/api/leads/pipeline", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; pipelines?: LeadPipeline[]; columns?: PipelineColumn[]; leads?: Lead[] }) => {
        const pipelines = j.pipelines ?? [];
        setData({ pipelines, columns: j.columns ?? [], leads: j.leads ?? [] });
        setPipelineId((pipelines.find((p) => p.isDefault) ?? pipelines[0])?.id ?? "");
      })
      .catch(() => setData({ pipelines: [], columns: [], leads: [] }));
  }, []);
  const now = useMemo(() => new Date(), []);
  const r = useMemo(() => {
    if (!data) return null;
    const cols = data.columns.filter((c) => !pipelineId || c.pipelineId === pipelineId || (!c.pipelineId && data.pipelines.find((p) => p.id === pipelineId)?.isDefault)).sort((a, b) => a.position - b.position);
    const ids = new Set(cols.map((c) => c.id));
    const leads = data.leads.filter((l) => !l.archived && ids.has(l.columnId));
    const prob = stageProbabilities(cols);
    const open = cols.filter((c) => stageKindOf(c) === "open");
    const won = cols.find((c) => stageKindOf(c) === "won");
    // Cuántos llegaron al menos a cada etapa abierta (los que están ahí o más adelante, o ganados).
    const reached = (i: number) => leads.filter((l) => {
      const c = cols.find((x) => x.id === l.columnId);
      if (!c) return false;
      const k = stageKindOf(c);
      return k === "won" || (k === "open" && open.indexOf(c) >= i);
    }).length;
    const rows = cols.map((c) => {
      const inStage = leads.filter((l) => l.columnId === c.id);
      const i = open.indexOf(c);
      const pass = stageKindOf(c) === "open" ? pct(i + 1 < open.length ? reached(i + 1) : won ? leads.filter((l) => l.columnId === won.id).length : 0, reached(i)) : null;
      return {
        col: c,
        count: inStage.length,
        value: inStage.reduce((a, l) => a + (l.estimatedBudget ?? 0), 0),
        days: inStage.length ? Math.round(inStage.reduce((a, l) => a + daysInStage(l, now), 0) / inStage.length) : 0,
        pass,
        prob: prob.get(c.id) ?? 0,
      };
    });
    const openLeads = leads.filter((l) => stageKindOf(cols.find((c) => c.id === l.columnId)) === "open");
    const wonLeads = won ? leads.filter((l) => l.columnId === won.id) : [];
    const velocity = wonLeads.length ? Math.round(wonLeads.reduce((a, l) => a + (new Date(stageEnteredAt(l)).getTime() - new Date(l.createdAt).getTime()) / DAY, 0) / wonLeads.length) : null;
    const risk = openLeads
      .map((l) => ({ l, days: daysInStage(l, now), touch: lastTouchAt(l) }))
      .filter((x) => x.days > 14)
      .sort((a, b) => b.days - a.days)
      .slice(0, 10);
    return {
      rows,
      value: openLeads.reduce((a, l) => a + (l.estimatedBudget ?? 0), 0),
      forecast: openLeads.reduce((a, l) => a + ((l.estimatedBudget ?? 0) * (prob.get(l.columnId) ?? 0)) / 100, 0),
      velocity,
      risk,
      worst: rows.filter((x) => x.pass !== null && x.count + 1 > 1).sort((a, b) => (a.pass ?? 100) - (b.pass ?? 100))[0] ?? null,
    };
  }, [data, pipelineId, now]);

  if (!data || !r) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>;
  return (
    <div className="flex flex-col gap-4">
      {data.pipelines.length > 1 ? (
        <select className="h-9 w-64 rounded-xl border border-slate-200 bg-white px-3 text-sm" value={pipelineId} onChange={(e) => setPipelineId(e.target.value)} aria-label="Proceso">
          {data.pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {p.folder ? `${p.folder} · ` : ""}
              {p.name}
            </option>
          ))}
        </select>
      ) : null}
      <Kpis
        items={[
          ["En presupuestos abiertos", money(r.value)],
          ["Podría entrar", money(r.forecast), "Según la etapa en que va cada persona"],
          ["Demoran en decidir", r.velocity === null ? "—" : `${r.velocity} ${r.velocity === 1 ? "día" : "días"}`, "Promedio hasta ser paciente"],
          ["Sin avanzar", r.risk.length, "Más de 14 días en la misma etapa"],
        ]}
      />
      <section className="overflow-x-auto rounded-[18px] border border-slate-200/70 bg-white">
        <table className="w-full text-left text-sm max-sm:[&_td]:px-3 max-sm:[&_th]:px-3 max-sm:[&_:is(td,th):nth-child(4)]:hidden max-sm:[&_:is(td,th):nth-child(6)]:hidden">
          <thead className="border-b border-slate-100 text-[13px] text-slate-500">
            <tr>
              {["Etapa", "Personas", "Presupuestos", "Días en la etapa", "Pasan a la siguiente", "Se harán pacientes"].map((h) => (
                <th key={h} className="px-4 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {r.rows.map((x, i) => (
              <tr key={x.col.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <span className="h-2 w-2 rounded-full" style={{ background: x.col.color }} /> {x.col.name}
                  </span>
                </td>
                <td className="px-4 py-2.5">{x.count}</td>
                <td className="px-4 py-2.5">{money(x.value)}</td>
                <td className={cn("px-4 py-2.5", x.days > 14 && "text-amber-700")}>{x.count ? `${x.days} ${x.days === 1 ? "día" : "días"}` : "—"}</td>
                <td className="px-4 py-2.5">
                  {x.pass === null ? (
                    <span className="text-slate-300">—</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 max-sm:hidden">
                        <span className="zs-bar-grow block h-full rounded-full bg-accent" style={{ width: `${x.pass}%` }} />
                      </span>
                      {x.pass}%
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{x.prob}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {r.worst && r.worst.pass !== null && r.worst.pass < 50 ? (
        <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Donde más gente se pierde: <b>{r.worst.col.name}</b>, solo el {r.worst.pass}% pasa a la etapa siguiente. Revisa qué pasa ahí (tiempos de respuesta, seguimiento, precio).
        </p>
      ) : null}
      <Section title="Llevan mucho en la misma etapa">
        {r.risk.length ? (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            {r.risk.map(({ l, days }) => (
              <li key={l.id}>
                <Link href={`/crm/interesados?lead=${encodeURIComponent(l.id)}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{l.name || "Sin nombre"}</span>
                  {l.estimatedBudget ? <span className="text-[13px] tabular-nums text-slate-600">{money(l.estimatedBudget)}</span> : null}
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                    {days} días<span className="max-sm:hidden"> en la etapa</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[18px] border border-dashed border-slate-300/70 px-6 py-8 text-center text-sm text-slate-500">Nadie lleva más de 14 días en la misma etapa.</p>
        )}
      </Section>
    </div>
  );
}

// ─── Audiencia ───────────────────────────────────────────────────────────────
function AudienceTab({ a }: { a: Audience }) {
  const max = Math.max(1, ...a.lists.map((l) => l.count));
  return (
    <div className="flex flex-col gap-4">
      <Kpis
        items={[
          ["Contactos", a.totals.contacts],
          ["Aceptan recibir mensajes", a.totals.consent, `${pct(a.totals.consent, a.totals.contacts)}% del total`],
          ["Falta preguntarles", a.totals.unknown, "Todavía no dicen si aceptan"],
          ["No quieren mensajes", a.totals.optOut],
        ]}
      />
      <section className="rounded-[18px] border border-slate-200/70 bg-white p-5">
        <p className="mb-4 text-sm font-semibold text-slate-800">Llegaron por semana (12 semanas) · en color, los que aceptaron recibir mensajes</p>
        <Bars label="Contactos nuevos por semana" data={a.weeks.map((w) => ({ key: w.week, a: w.leads + w.patients, b: Math.min(w.consents, w.leads + w.patients), title: `Semana del ${shortDay(w.week)}: ${w.leads} interesados, ${w.patients} pacientes, ${w.consents} aceptaron mensajes, ${w.optOuts} ya no quieren` }))} />
      </section>
      <Section title="Listas">
        <ul className="flex flex-col gap-2 rounded-[18px] border border-slate-200/70 bg-white p-4">
          {a.lists.map((l, i) => (
            <li key={`${l.name}-${i}`} className="grid grid-cols-[minmax(0,1.4fr)_1fr_40px] items-center sm:grid-cols-[minmax(0,220px)_1fr_48px] gap-3 text-sm">
              <span className="truncate text-slate-700">
                {l.name}
                {l.saved ? <span className="ml-1.5 text-xs text-slate-400">guardada</span> : null}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                <span className="zs-bar-grow block h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (l.count / max) * 100)}%`, animationDelay: `${i * 40}ms` }} />
              </span>
              <span className="text-right tabular-nums text-slate-600">{l.count}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

// ─── Llamadas ────────────────────────────────────────────────────────────────
function CallsTab({ c }: { c: Calls }) {
  const maxO = Math.max(1, ...c.byOutcome.map((o) => o.count));
  return (
    <div className="flex flex-col gap-4">
      <Kpis
        items={[
          ["Llamadas (30 días)", c.total],
          ["Contestaron", `${pct(c.connected, c.total)}%`, `${c.connected} de ${c.total}`],
          ["Contactos distintos", c.contacts],
          ["Por día", (c.total / 30).toLocaleString("es-CL", { maximumFractionDigits: 1 }), "Promedio"],
        ]}
      />
      <section className="rounded-[18px] border border-slate-200/70 bg-white p-5">
        <p className="mb-4 text-sm font-semibold text-slate-800">Llamadas por día · en color, las que contestaron</p>
        <Bars label="Llamadas por día" data={c.byDay.map((d) => ({ key: d.day, a: d.total, b: d.connected, title: `${shortDay(d.day)}: ${d.total} llamadas, ${d.connected} contestaron` }))} />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Resultados">
          <ul className="flex flex-col gap-2 rounded-[18px] border border-slate-200/70 bg-white p-4">
            {c.byOutcome.map((o, i) => (
              <li key={o.key} className="grid grid-cols-[minmax(0,130px)_1fr_36px] items-center sm:grid-cols-[150px_1fr_40px] gap-3 text-sm">
                <span className="truncate text-slate-700">{o.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <span className="zs-bar-grow block h-full rounded-full bg-accent" style={{ width: `${o.count ? Math.max(3, (o.count / maxO) * 100) : 0}%`, animationDelay: `${i * 40}ms` }} />
                </span>
                <span className="text-right tabular-nums text-slate-600">{o.count}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Por persona">
          {c.byAgent.length ? (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
              {c.byAgent.map((a, i) => (
                <li key={`${a.name}-${i}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-5 text-xs font-semibold text-slate-400">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{a.name}</span>
                  <span className="tabular-nums text-slate-600">{a.total} llamadas</span>
                  <span className="text-right tabular-nums text-slate-500 sm:w-28">{pct(a.connected, a.total)}% contestan</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-[18px] border border-dashed border-slate-300/70 px-6 py-8 text-center text-sm text-slate-500">Todavía no hay llamadas registradas. Se anotan en Contactos, con «Llamar a la lista».</p>
          )}
        </Section>
      </div>
    </div>
  );
}

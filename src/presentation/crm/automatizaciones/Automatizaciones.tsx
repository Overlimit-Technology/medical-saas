"use client";

/**
 * Automatizaciones del CRM (D-172, lienzo D-177): la lista de flujos (nombre, disparador, estado, cifras)
 * y las plantillas para empezar; cada flujo se abre en el editor a pantalla completa. Abajo, las reglas
 * automáticas de Tareas (las mismas de /tareas).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ChevronRight, Copy, ListChecks, Loader2, Plus, Search, Sparkles, Workflow, X } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { btnClass } from "@/presentation/ui/zs";
import { FLOW_TEMPLATES, type FlowInput, type FlowStatus } from "@/lib/crm/flows";
import type { FlowDto } from "@/server/crm/flows/FlowsService";
import { cardClass, CrmHeader, EmptyState, Section, Segmented, Switch } from "../ui";
import { TRIGGER_ICON, triggerSentence, type Refs } from "./meta";

type Rule = { key: string; label: string; description: string; enabled: boolean; open: number };
type Filter = "all" | FlowStatus;

export const STATUS_LABEL: Record<FlowStatus, string> = { draft: "Borrador", active: "Activo", paused: "En pausa" };
export const STATUS_TONE: Record<FlowStatus, string> = { draft: "bg-slate-100 text-slate-500", active: "bg-success-soft text-success", paused: "bg-amber-50 text-amber-700" };

const BLANK: FlowInput = { name: "Flujo sin nombre", allowReentry: false, trigger: { type: "lead_created", channel: null }, graph: { nodes: [{ id: "trigger", kind: "trigger", x: 0, y: 0 }], edges: [] } };
const COLS = "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.3fr)_130px_200px_100px_20px]";

export default function Automatizaciones({ flows, refs, rules }: { flows: FlowDto[]; refs: Refs; rules: Rule[] }) {
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<string | null>(null);
  const [view, setView] = useState<"flows" | "analytics">("flows");
  const counts = useMemo(
    () => ({ all: flows.length, active: flows.filter((f) => f.status === "active").length, paused: flows.filter((f) => f.status === "paused").length, draft: flows.filter((f) => f.status === "draft").length }),
    [flows],
  );
  const totals = flows.reduce((a, f) => ({ inProgress: a.inProgress + f.inProgress, completed: a.completed + f.completed, failed: a.failed + f.failed }), { inProgress: 0, completed: 0, failed: 0 });
  const shown = flows.filter((f) => (filter === "all" || f.status === filter) && (!q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase())));

  /** Crea el borrador y abre el editor. */
  async function create(key: string, input: FlowInput) {
    setCreating(key);
    try {
      const res = await fetch("/api/crm/flows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
      if (!res.ok || !d?.ok || !d.item) throw new Error(d?.error || "No se pudo crear el flujo.");
      router.push(`/crm/automatizaciones/${d.item.id}`);
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo crear el flujo." });
      setCreating(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <CrmHeader
        title="Automatizaciones"
        line={
          <>
            <b className="font-semibold text-slate-800">
              <Odometer value={counts.active} />
            </b>{" "}
            {counts.active === 1 ? "flujo activo" : "flujos activos"} · <b className="font-semibold text-slate-800">{totals.inProgress}</b> en curso ·{" "}
            <b className="font-semibold text-slate-800">{totals.completed}</b> completados
            {totals.failed ? (
              <>
                {" "}
                · <b className="font-semibold text-red-600">{totals.failed}</b> con error
              </>
            ) : null}
          </>
        }
        actions={
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={Boolean(creating)} onClick={() => void create("blank", BLANK)}>
            {creating === "blank" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" strokeWidth={2.2} />} Nuevo flujo
          </button>
        }
      />

      <Segmented label="Vista" value={view} onChange={setView} items={[{ id: "flows", label: "Flujos", count: flows.length }, { id: "analytics", label: "Analítica" }]} />

      {view === "analytics" ? (
        <Analytics />
      ) : flows.length ? (
        <>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[220px]">
              <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar flujo" aria-label="Buscar flujo" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-slate-400" />
              {q ? (
                <button type="button" onClick={() => setQ("")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </label>
            <Segmented
              label="Estado"
              value={filter}
              onChange={setFilter}
              items={[
                { id: "all", label: "Todos", count: counts.all },
                { id: "active", label: "Activos", count: counts.active },
                { id: "paused", label: "En pausa", count: counts.paused },
                { id: "draft", label: "Borradores", count: counts.draft },
              ]}
            />
          </div>
          <div className="overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            <div className={cn("hidden gap-4 border-b border-slate-100 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 lg:grid", COLS)}>
              <span>Flujo</span>
              <span>Disparador</span>
              <span>Estado</span>
              <span>Inscritos · en curso · listos</span>
              <span>Actualizado</span>
              <span />
            </div>
            <ul className="divide-y divide-slate-100">
              {shown.map((f, i) => (
                <li key={f.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
                  <FlowRow flow={f} refs={refs} />
                </li>
              ))}
              {!shown.length ? <li className="px-4 py-8 text-center text-[13px] text-slate-500">Ningún flujo en esta vista.</li> : null}
            </ul>
          </div>
        </>
      ) : (
        <EmptyState
          icon={<Workflow className="h-5 w-5" strokeWidth={1.9} />}
          title="Todavía no hay automatizaciones"
          text="Un flujo responde solo: cuando llega un interesado o envía un formulario, decide por dónde seguir y crea la tarea, avisa al equipo, lo mueve de etapa o le escribe. Empieza en blanco o con una plantilla."
        />
      )}

      {view === "flows" ? (
      <Section title="Empezar con una plantilla">
        <ul className="grid gap-2 md:grid-cols-3">
          {FLOW_TEMPLATES.map((t, i) => (
            <li key={t.key} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
              <button type="button" disabled={Boolean(creating)} onClick={() => void create(t.key, t.input)} className={cardClass.replace("gap-3", "gap-1.5").replace("p-4", "p-3.5")}>
                <span className="flex items-center gap-2 text-[13.5px] font-semibold text-slate-900">
                  {creating === t.key ? <Loader2 className="h-4 w-4 animate-spin text-accent-strong" /> : <Sparkles className="h-4 w-4 text-accent-strong" strokeWidth={1.9} />} {t.name}
                </span>
                <span className="text-[12.5px] text-slate-500">{t.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      ) : null}

      {view === "flows" ? (
        <div id="tareas-automaticas" className="scroll-mt-6">
          <Rules rules={rules} />
        </div>
      ) : null}
    </div>
  );
}

function FlowRow({ flow: f, refs }: { flow: FlowDto; refs: Refs }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const TriggerIcon = (f.trigger && TRIGGER_ICON[f.trigger.type]) || Workflow;
  const active = f.status === "active";
  const steps = f.graph.nodes.length - 1;

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/crm/flows/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status", status: next ? "active" : "paused" }) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !d?.ok) throw new Error(d?.error || "No se pudo cambiar el estado.");
      toast({ tone: "success", message: next ? "Flujo activo." : "Flujo en pausa." });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo cambiar el estado." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("group relative grid items-center gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:bg-slate-50/80", COLS)}>
      <Link href={`/crm/automatizaciones/${f.id}`} className="absolute inset-0" aria-label={`Abrir ${f.name}`} />
      <span className="pointer-events-none flex min-w-0 items-center gap-3">
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-[11px]", active ? "bg-accent text-white" : "bg-accent-mist text-accent-strong")}>
          <Workflow className="h-4 w-4" strokeWidth={2} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-slate-900">{f.name}</span>
          <span className="text-[12px] text-slate-500">
            {steps} {steps === 1 ? "paso" : "pasos"}
          </span>
        </span>
      </span>
      <span className="pointer-events-none flex min-w-0 items-center gap-1.5 text-[12.5px] text-slate-600">
        <TriggerIcon className="h-3.5 w-3.5 shrink-0 text-accent-strong" strokeWidth={2} />
        <span className="truncate">{triggerSentence(f.triggerReady ? f.trigger : null, refs)}</span>
      </span>
      <span className="relative z-[1] flex items-center gap-2">
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[f.status])}>{STATUS_LABEL[f.status]}</span>
        {f.status !== "draft" ? <Switch checked={active} disabled={busy} onChange={toggle} label={active ? "Pausar flujo" : "Activar flujo"} /> : null}
        <button
          type="button"
          aria-label={`Duplicar ${f.name}`}
          title="Duplicar"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const res = await fetch(`/api/crm/flows/${f.id}/duplicate`, { method: "POST" });
            const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
            setBusy(false);
            if (!res.ok || !d?.ok || !d.item) return toast({ tone: "error", message: d?.error || "No se pudo duplicar." });
            router.push(`/crm/automatizaciones/${d.item.id}`);
          }}
          className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-800 group-hover:opacity-100"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </span>
      <span className="pointer-events-none text-[12.5px] tabular-nums text-slate-600">
        <b className="font-semibold text-slate-900">{f.enrolled}</b> · {f.inProgress} · {f.completed}
        {f.failed ? <span className="ml-1.5 text-red-600">· {f.failed} con error</span> : null}
      </span>
      <span className="pointer-events-none text-[12px] text-slate-500">{new Date(f.updatedAt).toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
      <ChevronRight className="pointer-events-none hidden h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500 lg:block" />
    </div>
  );
}

type AnalyticsData = { byDay: Array<{ day: string; enrolled: number; completed: number; failed: number }>; errors: Array<{ flowId: string; flow: string; lead: string; note: string; at: string }>; total: number };

function Analytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/crm/flows/analytics", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: AnalyticsData; error?: string }) => (j.ok && j.item ? setData(j.item) : setError(j.error || "No se pudo cargar la analítica.")))
      .catch(() => setError("No se pudo cargar la analítica."));
  }, []);
  if (error) return <p className="text-[13px] text-red-600">{error}</p>;
  if (!data) return <p className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>;
  const max = Math.max(1, ...data.byDay.map((d) => d.enrolled));
  const sum = data.byDay.reduce((a, d) => ({ e: a.e + d.enrolled, c: a.c + d.completed, f: a.f + d.failed }), { e: 0, c: 0, f: 0 });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[18px] border border-slate-200/70 bg-slate-200/70">
        {[
          ["Inscripciones en 30 días", sum.e],
          ["Completadas", sum.c],
          ["Con error", sum.f],
        ].map(([k, v], i) => (
          <div key={k as string} className="zs-row-in bg-white px-4 py-3.5" style={{ "--k": i } as CSSProperties}>
            <p className="text-[12px] text-slate-500">{k}</p>
            <p className={cn("mt-1 font-display text-[24px] font-bold leading-none", k === "Con error" && Number(v) > 0 ? "text-red-600" : "text-slate-900")}>
              <Odometer value={Number(v)} />
            </p>
          </div>
        ))}
      </div>
      <section className="rounded-[18px] border border-slate-200/70 bg-white p-5">
        <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Inscripciones por día</p>
        <div className="flex h-40 items-end gap-1" role="img" aria-label="Inscripciones por día en los últimos 30 días">
          {data.byDay.map((d, i) => (
            <span key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
              <span className={cn("zs-col-grow block w-full rounded-t-[4px]", d.enrolled ? (d.failed ? "bg-amber-400" : "bg-accent") : "bg-slate-100")} style={{ height: `${d.enrolled ? Math.max(6, (d.enrolled / max) * 100) : 3}%`, animationDelay: `${i * 18}ms` }} />
              <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-1.5 py-0.5 text-[11px] text-white group-hover:block">
                {new Date(`${d.day}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" })}: {d.enrolled}
              </span>
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-slate-400">
          <span>hace 30 días</span>
          <span>hoy</span>
        </div>
      </section>
      <Section title="Errores recientes">
        {data.errors.length ? (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            {data.errors.map((e, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span className="min-w-0 flex-1">
                  <Link href={`/crm/automatizaciones/${e.flowId}`} className="text-[13.5px] font-semibold text-slate-900 hover:underline">
                    {e.flow}
                  </Link>
                  <span className="block text-[12.5px] text-slate-600">
                    {e.lead || "Interesado sin nombre"} · {e.note}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] text-slate-400">{new Date(e.at).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[18px] border border-dashed border-slate-300/70 px-6 py-8 text-center text-[13px] text-slate-500">Sin errores en los últimos 30 días.</p>
        )}
      </Section>
    </div>
  );
}

function Rules({ rules: initial }: { rules: Rule[] }) {
  const toast = useToast();
  const [rules, setRules] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  async function set(key: string, enabled: boolean) {
    setBusy(key);
    try {
      const res = await fetch("/api/tareas/reglas", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ruleKey: key, enabled }) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !d?.ok) throw new Error(d?.error || "No se pudo cambiar la regla.");
      setRules((cur) => cur.map((r) => (r.key === key ? { ...r, enabled } : r)));
      toast({ tone: "success", message: enabled ? "Regla encendida." : "Regla apagada: sus tareas abiertas se cancelan." });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo cambiar la regla." });
    } finally {
      setBusy(null);
    }
  }
  return (
    <Section title="Tareas automáticas" aside={<span className="text-[12px] text-slate-400">Crean y cierran pendientes solas · se ven en Tareas</span>}>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
        {rules.map((r) => (
          <li key={r.key} className="flex items-center gap-3 px-4 py-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">
              <ListChecks className="h-4 w-4" strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold text-slate-900">
                {r.label}
                {r.open ? <span className="ml-2 text-[12px] font-normal text-slate-500">{r.open} abiertas</span> : null}
              </span>
              <span className="block text-[12.5px] text-slate-500">{r.description}</span>
            </span>
            <Switch checked={r.enabled} disabled={busy === r.key} onChange={(v) => set(r.key, v)} label={`${r.enabled ? "Apagar" : "Encender"} «${r.label}»`} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

"use client";

/**
 * Seguimiento, como pestaña de Interesados (con su mismo diseño): las Tareas de contactabilidad en un
 * tablero Por hacer · En revisión · Hecha. Una fila de herramientas igual a la del embudo (buscar,
 * atajos con su cantidad, de quién, Más y "Nueva tarea") y columnas grises con tarjetas de tres líneas.
 * Se arrastra entre columnas (a "Hecha" respeta las dependencias); al pasar el cursor aparece ✓.
 * Las mismas tareas que /tareas: pasos, dependencias, repetición, comentarios, cronómetro y revisión
 * se editan en el panel de la tarea.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { AlertTriangle, Check, Ellipsis, Eye, Flame, Layers, MessageSquare, Plus, Search, Timer, X } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { cn } from "@/presentation/ui/cn";
import { useLiquidBox } from "@/presentation/ui/motion";
import { useDismiss } from "@/presentation/ui/useDismiss";
import { btnClass, Skel } from "@/presentation/ui/zs";
import { dueGroup } from "@/lib/tasks/dates";
import { TASK_TYPES, type TaskTypeKey } from "@/lib/tasks/catalog";
import TaskPanel from "@/presentation/tareas/TaskPanel";
import { TYPE_ICON, api, assigneeLabel, dueLabel, type TareasData, type Task } from "@/presentation/tareas/shared";
import { STEP_DOT, STEP_TEXT } from "../components/KanbanCard";
import { initialsOf } from "../leadInsights";
import TemplatesPanel from "./TemplatesPanel";

type Column = "todo" | "review" | "done";
type Quick = "all" | "overdue" | "today" | "unassigned" | "nodate";
export type SeguimientoSummary = { open: number; review: number; done7: number };

const COLUMNS: Array<{ id: Column; label: string; hint: string; color: string }> = [
  { id: "todo", label: "Por hacer", hint: "", color: "#50c9d5" },
  { id: "review", label: "En revisión", hint: "Esperan visto bueno", color: "#e8a020" },
  { id: "done", label: "Hecha", hint: "Últimos 7 días", color: "#10b981" },
];

const QUICK: Array<{ key: Quick; label: string; hint: string }> = [
  { key: "all", label: "Todas", hint: "Todas las tareas abiertas" },
  { key: "overdue", label: "Vencidas", hint: "Con la fecha ya pasada" },
  { key: "today", label: "Para hoy", hint: "Para hoy" },
  { key: "unassigned", label: "Sin responsable", hint: "Ni persona ni rol asignado" },
  { key: "nodate", label: "Sin fecha", hint: "Sin día para hacerla" },
];

const CONTACT_TYPES = new Set(["CALL", "MESSAGE", "FOLLOW_UP", "CONFIRM"]);
/** Contactabilidad: vinculada a un interesado, o de llamar, escribir, seguir o confirmar. */
const isContactTask = (t: Task) => Boolean(t.lead) || CONTACT_TYPES.has(t.type) || t.tags.includes("Llamadas");
const columnOf = (t: Task): Column => (t.status === "DONE" ? "done" : t.reviewRequestedAt ? "review" : "todo");
const DAY = 86_400_000;
const PREF = "zs-seguimiento-prefs";
const iconBtn = "grid h-9 w-9 place-items-center rounded-xl text-slate-500 outline-none transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60";
const menuItem = "zs-pop-item flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-white";

export default function SeguimientoBoard({ onSummary }: { onSummary?: (s: SeguimientoSummary) => void }) {
  const toast = useToast();
  const [data, setData] = useState<TareasData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [scope, setScope] = useState<"equipo" | "mias">("equipo");
  const [onlyContact, setOnlyContact] = useState(true);
  const [quick, setQuick] = useState<Quick>("all");
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });
  const [templates, setTemplates] = useState(false);
  const [drag, setDrag] = useState<{ id: string; from: Column } | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const [moved, setMoved] = useState<{ id: string; seq: number } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREF) ?? "{}");
      if (p.scope === "mias" || p.scope === "equipo") setScope(p.scope);
      if (typeof p.onlyContact === "boolean") setOnlyContact(p.onlyContact);
    } catch {}
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(PREF, JSON.stringify({ scope, onlyContact }));
    } catch {}
  }, [scope, onlyContact]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const json = await api<{ data: TareasData }>("/api/tareas");
      setData(json.data);
      setStatus("ready");
    } catch {
      if (!silent) setStatus("error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const reload = () => {
    void load(true);
    refreshShell();
  };

  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const base = useMemo(() => tasks.filter((t) => !t.isBatch && (scope === "equipo" || t.mine) && (!onlyContact || isContactTask(t))), [tasks, scope, onlyContact]);
  const weekAgo = now.getTime() - 7 * DAY;

  const quickOf = useCallback(
    (t: Task, key: Quick) => {
      if (key === "all") return true;
      if (key === "overdue") return dueGroup(t.dueAt, t.dueHasTime, now) === "vencidas";
      if (key === "today") return dueGroup(t.dueAt, t.dueHasTime, now) === "hoy";
      if (key === "unassigned") return !t.assignedToUserId && !t.assignedRole;
      return !t.dueAt;
    },
    [now],
  );

  const counts = useMemo(() => {
    const open = base.filter((t) => t.status === "OPEN");
    return Object.fromEntries(QUICK.map((x) => [x.key, open.filter((t) => quickOf(t, x.key)).length])) as Record<Quick, number>;
  }, [base, quickOf]);

  const summary = useMemo<SeguimientoSummary>(
    () => ({
      open: base.filter((t) => t.status === "OPEN").length,
      review: base.filter((t) => t.status === "OPEN" && t.reviewRequestedAt).length,
      done7: base.filter((t) => t.status === "DONE" && t.completedAt && new Date(t.completedAt).getTime() >= weekAgo).length,
    }),
    [base, weekAgo],
  );
  useEffect(() => {
    if (status === "ready") onSummary?.(summary);
  }, [status, summary, onSummary]);

  const columns = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const byCol: Record<Column, Task[]> = { todo: [], review: [], done: [] };
    for (const t of base) {
      if (needle && ![t.title, t.lead?.name, t.patient?.name, ...t.tags].filter(Boolean).join(" ").toLowerCase().includes(needle)) continue;
      const col = columnOf(t);
      if (col === "done") {
        if (!t.completedAt || new Date(t.completedAt).getTime() < weekAgo) continue;
      } else if (!quickOf(t, quick)) continue;
      byCol[col].push(t);
    }
    const byDue = (a: Task, b: Task) => (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") || Number(b.priority === "HIGH") - Number(a.priority === "HIGH");
    byCol.todo.sort(byDue);
    byCol.review.sort(byDue);
    byCol.done.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
    byCol.done = byCol.done.slice(0, 40);
    return byCol;
  }, [base, q, quick, quickOf, weekAgo]);

  // ── Mover entre columnas ───────────────────────────────────────────────────
  const patchLocal = (id: string, patch: Partial<Task>) => setData((d) => (d ? { ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) } : d));

  const move = async (id: string, to: Column) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    const from = columnOf(t);
    if (from === to) return;
    const before = { status: t.status, reviewRequestedAt: t.reviewRequestedAt, completedAt: t.completedAt };
    // Al tiro en pantalla; si el servidor dice que no (p. ej. depende de otra abierta), vuelve.
    patchLocal(
      id,
      to === "done"
        ? { status: "DONE", completedAt: new Date().toISOString(), reviewRequestedAt: null }
        : to === "review"
          ? { status: "OPEN", reviewRequestedAt: new Date().toISOString(), completedAt: null }
          : { status: "OPEN", reviewRequestedAt: null, completedAt: null },
    );
    setMoved({ id, seq: Date.now() });
    try {
      if (to === "done") await api(`/api/tareas/${id}`, { method: "PATCH", json: { status: "DONE" } });
      else if (to === "review") {
        if (t.status === "DONE") await api(`/api/tareas/${id}`, { method: "PATCH", json: { status: "OPEN" } });
        await api(`/api/tareas/${id}`, { method: "PATCH", json: { reviewRequested: true } });
      } else await api(`/api/tareas/${id}`, { method: "PATCH", json: t.status === "DONE" ? { status: "OPEN" } : { reviewRequested: false } });
      toast({
        tone: "success",
        message: to === "done" ? (t.recurrence ? `Hecha: ${t.title}. La siguiente ya quedó agendada.` : `Hecha: ${t.title}`) : to === "review" ? `En revisión: ${t.title}` : `Por hacer: ${t.title}`,
        action:
          to === "done" && !t.recurrence
            ? {
                label: "Deshacer",
                onClick: async () => {
                  await api(`/api/tareas/${id}`, { method: "PATCH", json: { status: "OPEN" } });
                  if (from === "review") await api(`/api/tareas/${id}`, { method: "PATCH", json: { reviewRequested: true } });
                  reload();
                },
              }
            : undefined,
      });
      reload();
    } catch (e) {
      patchLocal(id, before);
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo mover." });
    }
  };

  const onDrop = (e: DragEvent, to: Column) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/plain") || drag?.id;
    setDrag(null);
    if (id) void move(id, to);
  };

  if (status === "error") {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[18px] border border-slate-200/70 bg-white px-6 py-14 text-center">
        <AlertTriangle className="h-7 w-7 text-warning" strokeWidth={1.8} />
        <b className="font-display text-[16px] text-slate-900">No pudimos cargar el seguimiento</b>
        <p className="max-w-sm text-[13.5px] text-slate-500">Las tareas están bien guardadas; puede ser la conexión.</p>
        <button type="button" onClick={() => void load()} className={btnClass("quiet", "sm")}>
          Reintentar
        </button>
      </div>
    );
  }

  if (status === "loading" || !data) return <BoardSkeleton />;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Toolbar
        q={q}
        onQ={setQ}
        quick={quick}
        onQuick={setQuick}
        counts={counts}
        scope={scope}
        onScope={setScope}
        onlyContact={onlyContact}
        onOnlyContact={setOnlyContact}
        onTemplates={() => setTemplates(true)}
        onAdd={() => setPanel({ open: true, task: null })}
      />

      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-1">
        {COLUMNS.map((col) => {
          const items = columns[col.id];
          const target = drag !== null && drag.from !== col.id;
          return (
            <section
              key={col.id}
              aria-label={`${col.label}: ${items.length} tareas`}
              onDragOver={(e) => {
                if (!target) return;
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === col.id ? null : o));
              }}
              onDrop={(e) => onDrop(e, col.id)}
              className={cn(
                "relative flex min-w-[250px] flex-1 flex-col rounded-[18px] bg-slate-100/70 transition-shadow duration-300",
                over === col.id && "shadow-[inset_0_0_0_2px_var(--t)]",
              )}
              style={{ "--t": col.color } as CSSProperties}
            >
              <div className="group relative flex items-center gap-2 px-3.5 pb-1 pt-3">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: col.color }} />
                <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{col.label}</span>
                <span className="shrink-0 text-[12px] font-medium tabular-nums text-slate-400">{items.length}</span>
                {col.hint ? <span className="ml-auto whitespace-nowrap text-[12px] text-slate-400">{col.hint}</span> : null}
                {col.id === "todo" ? (
                  <button
                    type="button"
                    onClick={() => setPanel({ open: true, task: null })}
                    className="ml-auto grid h-7 w-7 scale-90 place-items-center rounded-lg text-slate-500 opacity-0 transition-[opacity,transform,background-color,color] duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:bg-white hover:text-slate-900 group-hover:scale-100 group-hover:opacity-100 focus-visible:scale-100 focus-visible:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100"
                    aria-label="Nueva tarea"
                    title="Nueva tarea"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </button>
                ) : null}
              </div>
              <ul className="flex flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2.5 pt-1.5">
                {items.map((t, i) => (
                  <TaskCard
                    key={t.id}
                    t={t}
                    index={i}
                    now={now}
                    color={col.color}
                    showAssignee={scope === "equipo"}
                    moved={moved?.id === t.id ? moved.seq : null}
                    onOpen={() => setPanel({ open: true, task: t })}
                    onDone={col.id !== "done" ? () => void move(t.id, "done") : undefined}
                    onDragStart={() => setDrag({ id: t.id, from: col.id })}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                  />
                ))}
                {!items.length ? (
                  col.id === "todo" && !target ? (
                    <li>
                      <button
                        type="button"
                        onClick={() => setPanel({ open: true, task: null })}
                        className="flex h-20 w-full items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-slate-300/70 text-[12px] text-slate-400 transition-colors hover:border-slate-400 hover:text-slate-600"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2.2} /> Agregar
                      </button>
                    </li>
                  ) : (
                    <li
                      className={cn(
                        "flex h-20 items-center justify-center rounded-[14px] border border-dashed px-3 text-center text-[12px] transition-colors",
                        target ? "border-[var(--t)] text-slate-600" : "border-slate-300/70 text-slate-400",
                      )}
                    >
                      {target ? `Soltar en ${col.label.toLowerCase()}` : col.id === "review" ? "Nada esperando revisión" : "Nada cerrado esta semana"}
                    </li>
                  )
                ) : null}
              </ul>
            </section>
          );
        })}
      </div>

      <TaskPanel
        open={panel.open}
        task={panel.task}
        team={data.team}
        canLinkPatients={data.can.batch}
        tasks={tasks}
        defaults={{ type: "CALL" as TaskTypeKey }}
        onChanged={() => void load(true)}
        onClose={() => setPanel({ open: false, task: null })}
        onSaved={(message, undo) => {
          setPanel({ open: false, task: null });
          toast({ tone: "success", message, action: undo ? { label: "Deshacer", onClick: async () => { await undo(); reload(); } } : undefined });
          reload();
        }}
      />
      <TemplatesPanel open={templates} team={data.team} onClose={() => setTemplates(false)} onApplied={reload} />
    </div>
  );
}

/** Fila de herramientas: la misma del embudo (buscar, atajos con píldora, Más y el botón principal). */
function Toolbar({
  q,
  onQ,
  quick,
  onQuick,
  counts,
  scope,
  onScope,
  onlyContact,
  onOnlyContact,
  onTemplates,
  onAdd,
}: {
  q: string;
  onQ: (v: string) => void;
  quick: Quick;
  onQuick: (q: Quick) => void;
  counts: Record<Quick, number>;
  scope: "equipo" | "mias";
  onScope: (s: "equipo" | "mias") => void;
  onlyContact: boolean;
  onOnlyContact: (v: boolean) => void;
  onTemplates: () => void;
  onAdd: () => void;
}) {
  const chipsRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [measured, setMeasured] = useState<{ left: number; width: number } | null>(null);
  useDismiss(moreOpen, () => setMoreOpen(false), moreRef);
  useLayoutEffect(() => {
    const el = chipsRef.current?.querySelector<HTMLElement>(`[data-quick="${quick}"]`);
    setMeasured(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, [quick, counts]);
  const pill = useLiquidBox(measured, true);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 lg:flex-nowrap">
      <label className="flex h-9 w-full shrink-0 items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[196px]">
        <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
        <input
          value={q}
          onChange={(e) => onQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onQ("")}
          placeholder="Buscar"
          aria-label="Buscar tarea, persona o etiqueta"
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-400"
        />
        {q ? (
          <button type="button" onClick={() => onQ("")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        ) : null}
      </label>

      <div
        ref={chipsRef}
        role="group"
        aria-label="Atajos"
        className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] lg:flex-1 lg:[mask-image:linear-gradient(to_right,#000_calc(100%-14px),transparent)]"
      >
        {pill ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(13,27,42,.12)] transition-[left,width] duration-[260ms] [transition-timing-function:cubic-bezier(.22,1,.36,1)]"
            style={{ left: pill.left, width: pill.width }}
          />
        ) : null}
        {QUICK.map((x) => {
          const active = x.key === quick;
          const n = counts[x.key] ?? 0;
          return (
            <button
              key={x.key}
              type="button"
              data-quick={x.key}
              aria-pressed={active}
              title={x.hint}
              onClick={() => onQuick(active && x.key !== "all" ? "all" : x.key)}
              className={cn("relative z-[1] inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors duration-200", active ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900")}
            >
              {x.key === "overdue" && n > 0 ? <span className="zs-breath h-1.5 w-1.5 rounded-full bg-[#e5484d]" aria-hidden="true" /> : null}
              {x.label}
              <span className={cn("text-[12px] tabular-nums", active ? "text-slate-500" : "text-slate-400")}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {/* De quién: igual que el selector tablero/lista del embudo. */}
        <div role="tablist" aria-label="De quién" className="inline-flex rounded-xl bg-slate-200/50 p-0.5">
          {(["equipo", "mias"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={scope === s}
              onClick={() => onScope(s)}
              className={cn(
                "h-8 rounded-[10px] px-2.5 text-[12.5px] font-medium outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-accent/60",
                scope === s ? "bg-white text-slate-900 shadow-[0_1px_3px_rgba(13,27,42,.12)]" : "text-slate-500 hover:text-slate-900",
              )}
            >
              {s === "mias" ? "Mías" : "Equipo"}
            </button>
          ))}
        </div>

        <div ref={moreRef} className="relative">
          <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen} aria-label="Más opciones" className={iconBtn}>
            <Ellipsis className="h-4 w-4" strokeWidth={2} />
          </button>
          {moreOpen ? (
            <div role="menu" className="zs-glass-strong zs-pop-menu absolute right-0 top-[calc(100%+6px)] z-40 w-64 rounded-[16px] p-1.5" style={{ "--ox": "100%" } as CSSProperties}>
              <button
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  setMoreOpen(false);
                  onTemplates();
                }}
              >
                <Layers className="h-4 w-4" strokeWidth={1.9} />
                Plantillas de seguimiento
              </button>
              <label className={cn(menuItem, "cursor-pointer")} style={{ "--k": 1 } as CSSProperties} title="Llamar, escribir, seguir, confirmar y lo vinculado a interesados">
                <input type="checkbox" checked={onlyContact} onChange={(e) => onOnlyContact(e.target.checked)} className="h-4 w-4 rounded accent-[rgb(var(--rd-accent-strong))]" />
                Solo tareas de contacto
              </label>
            </div>
          ) : null}
        </div>

        <button type="button" onClick={onAdd} className={btnClass("primary", "sm", "ml-1 !h-9 max-sm:!w-9 max-sm:!px-0")}>
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          <span className="max-sm:sr-only">Nueva tarea</span>
        </button>
      </div>
    </div>
  );
}

/** Tarjeta de tarea en tres líneas, como la del embudo: qué; tipo y con quién; cuándo y cómo va. */
function TaskCard({
  t,
  index,
  now,
  color,
  showAssignee,
  moved,
  onOpen,
  onDone,
  onDragStart,
  onDragEnd,
}: {
  t: Task;
  index: number;
  now: Date;
  color: string;
  showAssignee: boolean;
  moved: number | null;
  onOpen: () => void;
  onDone?: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const Icon = TYPE_ICON[t.type as TaskTypeKey] ?? TYPE_ICON.OTHER;
  const done = t.status === "DONE";
  const group = dueGroup(t.dueAt, t.dueHasTime, now);
  // Mismo punto y color de texto que el "próximo paso" de las tarjetas del embudo.
  const tone = done ? null : !t.dueAt ? "none" : group === "vencidas" ? "overdue" : group === "hoy" ? "today" : group === "semana" ? "soon" : "later";
  const who = t.lead?.name ?? t.patient?.name ?? null;
  const assigned = showAssignee && Boolean(t.assignedToName || t.assignedRole);
  const blocked = !done && t.dependsOn && !t.dependsOn.done;
  return (
    <li
      key={moved ?? undefined}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", t.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn("zs-row-in rounded-[14px]", moved !== null && "zs-moved")}
      style={{ "--k": Math.min(index, 10), "--t": color } as CSSProperties}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        aria-label={`${t.title}. ${done ? "Hecha" : t.dueAt ? dueLabel(t, now) : "Sin fecha"}`}
        className={cn(
          "zs-quick-host group relative cursor-grab select-none rounded-[14px] border border-slate-200/70 bg-white py-3 pl-4 pr-3.5 shadow-[0_1px_2px_rgba(13,27,42,.04)] outline-none transition-[box-shadow,border-color,transform] duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)] hover:-translate-y-px hover:border-slate-300/80 hover:shadow-[0_10px_22px_-16px_rgba(13,27,42,.4)] focus-visible:ring-2 focus-visible:ring-accent/60 active:cursor-grabbing",
          done && "bg-white/70",
        )}
      >
        {/* Marca fina con el color de la columna, como las tarjetas del embudo. */}
        <span aria-hidden="true" className="absolute inset-y-3 left-0 w-[3px] rounded-r-full" style={{ backgroundColor: color }} />

        <p className={cn("flex items-center gap-1.5 pr-1 text-[13.5px] font-semibold leading-snug", done ? "text-slate-400" : "text-slate-900", onDone && "[@media(hover:hover)]:group-hover:pr-8")}>
          <span className={cn("truncate", done && "line-through decoration-slate-300")}>{t.title}</span>
          {t.priority === "HIGH" && !done ? <Flame className="h-3.5 w-3.5 shrink-0 text-[#e5484d]" strokeWidth={2.2} aria-label="Prioridad alta" /> : null}
          {done ? <Check className="h-3.5 w-3.5 shrink-0 text-success" strokeWidth={2.6} aria-hidden /> : null}
        </p>

        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-slate-500">
          <Icon className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">
            {TASK_TYPES[t.type as TaskTypeKey]?.label ?? "Tarea"}
            {who ? ` · ${who}` : ""}
          </span>
        </p>

        <div className="mt-2 flex items-center justify-between gap-2 text-[12px]">
          {done ? (
            <span className="flex min-w-0 items-center gap-1.5 text-slate-400">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
              <span className="truncate">Hecha {t.completedAt ? dueLabel({ dueAt: t.completedAt, dueHasTime: true }, now).toLowerCase() : ""}</span>
            </span>
          ) : (
            <span className={cn("flex min-w-0 items-center gap-1.5", blocked ? "text-[#a14806]" : STEP_TEXT[tone!])} title={blocked ? `Depende de «${t.dependsOn!.title}»` : undefined}>
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", blocked ? "bg-[#e8a020]" : STEP_DOT[tone!])} aria-hidden="true" />
              <span className="truncate">{blocked ? "Bloqueada por otra tarea" : !t.dueAt ? "Sin fecha" : group === "vencidas" ? `Vencida · ${dueLabel(t, now)}` : dueLabel(t, now)}</span>
            </span>
          )}
          <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-slate-400">
            {t.subtasks ? (
              <span className="tabular-nums" title="Pasos hechos">
                {t.subtasks.done}/{t.subtasks.total}
              </span>
            ) : null}
            {t.commentCount ? (
              <span className="inline-flex items-center gap-0.5" title="Comentarios">
                <MessageSquare className="h-3 w-3" aria-hidden />
                {t.commentCount}
              </span>
            ) : null}
            {t.timerStartedAt ? <Timer className="h-3 w-3 text-[#be123c]" aria-label="Cronómetro corriendo" /> : null}
            {t.reviewRequestedAt && !done ? <Eye className="h-3 w-3 text-[#a14806]" aria-label="En revisión" /> : null}
            {assigned ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-600" title={`Para: ${assigneeLabel(t)}`}>
                {t.assignedToName ? initialsOf(t.assignedToName) : assigneeLabel(t)}
              </span>
            ) : null}
          </span>
        </div>

        {/* Al pasar el cursor: marcarla como hecha (como "Avanzar" en el embudo). */}
        {onDone ? (
          <div className="zs-quick absolute right-2.5 top-2.5 z-[2] flex items-center bg-white" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={onDone}
              title={t.reviewRequestedAt ? "Aprobar y cerrar" : "Marcar como hecha"}
              aria-label={t.reviewRequestedAt ? `Aprobar y cerrar: ${t.title}` : `Marcar como hecha: ${t.title}`}
              className="grid h-6 w-6 place-items-center rounded-md bg-slate-900 text-white transition-transform duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:scale-110"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function BoardSkeleton() {
  return (
    <div className="zs-skel-wrap flex h-full min-h-0 flex-col gap-3" aria-busy="true" aria-label="Cargando el seguimiento">
      <div className="flex items-center gap-2">
        <Skel className="h-9 w-48 rounded-xl" />
        <Skel className="h-7 w-80 rounded-lg" />
        <Skel className="ml-auto h-9 w-40 rounded-xl" />
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        {COLUMNS.map((c) => (
          <div key={c.id} className="flex min-w-[250px] flex-1 flex-col gap-2 rounded-[18px] bg-slate-100/70 p-2.5">
            <Skel className="h-3.5 w-24" />
            {Array.from({ length: 3 }, (_, j) => (
              <Skel key={j} className="h-[86px] w-full rounded-[14px]" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

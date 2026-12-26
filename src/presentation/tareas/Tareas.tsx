"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Eye, GripVertical, ListChecks, Mail, MessageSquare, Plus, SlidersHorizontal, Timer, Zap } from "lucide-react";
import { Button, Card, Chip, CompleteToggle, EmptyState, ErrorState, Input, SkeletonRows, cn, useToast } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { TASK_TYPES, type TaskTypeKey } from "@/lib/tasks/catalog";
import { GROUP_LABEL, addDays, chileDay, dueGroup, endOfWeek, type DueGroup } from "@/lib/tasks/dates";
import { parseTask } from "@/lib/tasks/parse";
import { BatchPanel, NewBatchPanel } from "./BatchPanels";
import QuickChips, { type QuickValue } from "./QuickChips";
import TaskPanel from "./TaskPanel";
import { TYPE_ICON, api, assigneeLabel, dueLabel, timeOf, type TareasData, type Task } from "./shared";

type View = "hoy" | "semana" | "todas" | "hechas";
type Scope = "mias" | "equipo";

const VIEWS: { key: View; label: string; groups: DueGroup[] }[] = [
  { key: "hoy", label: "Hoy", groups: ["vencidas", "hoy"] },
  { key: "semana", label: "Esta semana", groups: ["vencidas", "hoy", "semana"] },
  { key: "todas", label: "Todas", groups: ["vencidas", "hoy", "semana", "despues", "sinfecha"] },
  { key: "hechas", label: "Hechas", groups: [] },
];

const PREF = "zs-tareas-prefs";
const NO_FIX = { value: {}, keepDate: false, keepTime: false };

/** Día al que se mueve una tarea al soltarla sobre un grupo (arrastrar para reprogramar). */
function targetDate(group: DueGroup, today: string): string | null {
  if (group === "hoy") return today;
  if (group === "semana") {
    const tomorrow = addDays(today, 1);
    return tomorrow <= endOfWeek(today) ? tomorrow : endOfWeek(today);
  }
  if (group === "despues") return addDays(endOfWeek(today), 1);
  return null;
}

/**
 * Tareas (sesión 7, referencia Wynlo): crear escribiendo y Enter (con lenguaje natural opcional),
 * Hoy / Esta semana / Todas / Hechas, Mías / Del equipo, chips por tipo, grupos por vencimiento,
 * arrastrar para reprogramar y completar con animación y "Deshacer".
 */
export default function Tareas() {
  const toast = useToast();
  const [data, setData] = useState<TareasData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [view, setView] = useState<View>("hoy");
  const [scope, setScope] = useState<Scope>("mias");
  const [typeFilter, setTypeFilter] = useState<TaskTypeKey | "">("");
  const [text, setText] = useState("");
  /** Lo que la persona corrigió con un clic en las etiquetas, y lo que pidió dejar en el título. */
  const [fix, setFix] = useState<{ value: Partial<QuickValue>; keepDate: boolean; keepTime: boolean }>(NO_FIX);
  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState<string[]>([]);
  const [panel, setPanel] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });
  const [batchId, setBatchId] = useState<string | null>(null);
  const [newBatch, setNewBatch] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overGroup, setOverGroup] = useState<DueGroup | null>(null);
  const [now, setNow] = useState(() => new Date());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREF) ?? "{}");
      if (p.view) setView(p.view);
      if (p.scope) setScope(p.scope);
    } catch {}
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(PREF, JSON.stringify({ view, scope }));
    } catch {}
  }, [view, scope]);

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

  // ?tarea=<id> (desde una mención en la campana): abre esa tarea al cargar.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("tarea");
    if (!id) return;
    wanted.current = id;
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  useEffect(() => {
    if (!data || !wanted.current) return;
    const t = data.tasks.find((x) => x.id === wanted.current);
    wanted.current = null;
    if (t) {
      setView(t.status === "DONE" ? "hechas" : "todas");
      setScope("equipo");
      if (t.isBatch) setBatchId(t.id);
      else setPanel({ open: true, task: t });
    }
  }, [data]);

  const reload = () => {
    void load(true);
    refreshShell();
  };

  const today = chileDay(now);
  const read = text.trim().length > 2 ? parseTask(text, today, { now: timeOf(now.toISOString()), ...data?.hours, keepDate: fix.keepDate, keepTime: fix.keepTime }) : null;
  const parsed = read ? { ...read, ...fix.value } : null;

  const tasks = data?.tasks ?? [];
  const inScope = tasks.filter((t) => scope === "equipo" || t.mine);
  const open = inScope.filter((t) => t.status === "OPEN" || completing.includes(t.id));
  const groupOf = (t: Task) => dueGroup(t.dueAt, t.dueHasTime, now);
  const viewDef = VIEWS.find((v) => v.key === view)!;
  const inView = view === "hechas" ? inScope.filter((t) => t.status === "DONE" && !completing.includes(t.id)) : open.filter((t) => viewDef.groups.includes(groupOf(t)));
  const shown = inView.filter((t) => !typeFilter || t.type === typeFilter);

  const typeCounts = useMemo(() => {
    const m = new Map<TaskTypeKey, number>();
    inView.forEach((t) => m.set(t.type as TaskTypeKey, (m.get(t.type as TaskTypeKey) ?? 0) + 1));
    return m;
  }, [inView]);

  const summary = {
    today: open.filter((t) => groupOf(t) === "hoy").length,
    overdue: open.filter((t) => groupOf(t) === "vencidas").length,
    doneToday: inScope.filter((t) => t.status === "DONE" && t.completedAt && chileDay(t.completedAt) === today).length,
  };
  const viewCount = (v: View) =>
    v === "hechas" ? inScope.filter((t) => t.status === "DONE").length : open.filter((t) => VIEWS.find((x) => x.key === v)!.groups.includes(groupOf(t))).length;

  // ── Acciones ──
  const quickAdd = async () => {
    if (!text.trim()) return;
    setAdding(true);
    try {
      await api("/api/tareas", { method: "POST", json: parsed ? { title: parsed.title, type: parsed.type, dueDate: parsed.date, dueTime: parsed.date ? parsed.time : null } : { text: text.trim() } });
      setText("");
      setFix(NO_FIX);
      toast({ tone: "success", message: parsed?.date ? `Tarea creada para ${dueLabel({ dueAt: `${parsed.date}T15:00:00Z`, dueHasTime: false }, now).toLowerCase()}${parsed.time ? ` a las ${parsed.time}` : ""}.` : "Tarea creada." });
      reload();
      inputRef.current?.focus();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo crear." });
    } finally {
      setAdding(false);
    }
  };

  const setDone = async (t: Task, done: boolean) => {
    if (done) setCompleting((c) => [...c, t.id]);
    try {
      await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { status: done ? "DONE" : "OPEN" } });
      // Deja ver el ✓ antes de sacar la fila.
      window.setTimeout(() => {
        setCompleting((c) => c.filter((x) => x !== t.id));
        reload();
      }, done ? 650 : 0);
      toast({
        tone: "success",
        message: done ? `Hecha: ${t.title}` : `Abierta de nuevo: ${t.title}`,
        action: {
          label: "Deshacer",
          onClick: async () => {
            await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { status: done ? "OPEN" : "DONE" } });
            reload();
          },
        },
      });
    } catch (e) {
      setCompleting((c) => c.filter((x) => x !== t.id));
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    }
  };

  const reschedule = async (taskId: string, group: DueGroup) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t || group === "vencidas" || groupOf(t) === group) return;
    const date = targetDate(group, today);
    let time = t.dueHasTime && t.dueAt ? timeOf(t.dueAt) : null;
    // Si se mueve a hoy y esa hora ya pasó, queda para hoy sin hora (no nace vencida).
    if (group === "hoy" && time && time < timeOf(now.toISOString())) time = null;
    const before = { dueDate: t.dueAt ? chileDay(t.dueAt) : null, dueTime: t.dueHasTime && t.dueAt ? timeOf(t.dueAt) : null };
    // Se mueve al tiro en pantalla; si falla, vuelve.
    setData((d) => (d ? { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, dueAt: date ? new Date(`${date}T${time ?? "12:00"}:00-03:00`).toISOString() : null } : x)) } : d));
    try {
      await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { dueDate: date, dueTime: date ? time : null } });
      toast({
        tone: "success",
        message: date ? `"${t.title}" pasó a ${GROUP_LABEL[group].toLowerCase()}.` : `"${t.title}" quedó sin fecha.`,
        action: { label: "Deshacer", onClick: async () => { await api(`/api/tareas/${t.id}`, { method: "PATCH", json: before }); reload(); } },
      });
      reload();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo reprogramar." });
      reload();
    }
  };

  // ── Render ──
  if (status === "error") {
    return (
      <Card className="mx-auto max-w-3xl">
        <ErrorState title="No pudimos cargar las tareas" onRetry={() => void load()} />
      </Card>
    );
  }

  const groups: { key: DueGroup | "hechas"; items: Task[] }[] =
    view === "hechas"
      ? [{ key: "hechas", items: [...shown].sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")) }]
      : viewDef.groups.map((g) => ({ key: g, items: shown.filter((t) => groupOf(t) === g) }));

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Tareas</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {status === "ready" ? (
              <>
                {summary.today} para hoy · <span className={summary.overdue ? "font-semibold text-danger" : ""}>{summary.overdue} {summary.overdue === 1 ? "vencida" : "vencidas"}</span> · {summary.doneToday} {summary.doneToday === 1 ? "hecha" : "hechas"} hoy
              </>
            ) : (
              "Llamar, cobrar, confirmar, responder: lo pendiente y cuándo."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.can.rules ? (
            <Button size="sm" variant="ghost" icon={Zap} onClick={() => window.location.assign("/tareas/automatizaciones")}>Tareas que se crean solas</Button>
          ) : null}
          <div className="flex rounded-full border border-line bg-surface p-1" role="group" aria-label="De quién">
            {(["mias", "equipo"] as Scope[]).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scope === s}
                onClick={() => setScope(s)}
                className={cn("h-8 rounded-full px-4 text-sm font-medium", scope === s ? "bg-accent-strong text-white dark:text-canvas" : "text-ink-2 hover:text-ink")}
              >
                {s === "mias" ? "Mías" : "Del equipo"}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Crear escribiendo y Enter */}
      <Card padded={false} className="flex flex-col gap-2 p-3 sm:p-4">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void quickAdd();
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              ref={inputRef}
              icon={Plus}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (!e.target.value.trim()) setFix(NO_FIX);
              }}
              placeholder="Ej.: Llamar a Juan mañana a las 10"
              aria-label="Nueva tarea"
              trailing={<kbd className="hidden items-center gap-1 rounded-md border border-line px-1.5 text-[11px] text-ink-3 sm:inline-flex"><CornerDownLeft className="h-3 w-3" aria-hidden />Enter</kbd>}
            />
          </div>
          {/* En celular aparece al escribir: sin teclado con Enter a la vista no se sabía cómo guardarla. */}
          <Button type="submit" loading={adding} disabled={!text.trim()} className={text.trim() ? undefined : "max-sm:hidden"}>Agregar</Button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          {parsed && (parsed.date || parsed.type !== "OTHER") ? (
            <QuickChips
              value={parsed}
              today={today}
              now={now}
              onChange={(patch) => setFix((f) => ({ ...f, value: { ...f.value, ...patch } }))}
              onKeepDate={() => setFix((f) => ({ value: { type: f.value.type ?? parsed.type }, keepDate: true, keepTime: true }))}
              onKeepTime={() => setFix((f) => ({ ...f, value: { ...f.value, time: undefined }, keepTime: true }))}
            />
          ) : (
            <span>Puedes escribir “hoy”, “mañana”, “el viernes”, “15/11” o “a las 10”.</span>
          )}
          <span className="ml-auto flex flex-wrap justify-end gap-1">
            <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setPanel({ open: true, task: null })}>Más opciones</Button>
            {data?.can.batch ? <Button size="sm" variant="ghost" icon={Mail} onClick={() => setNewBatch(true)}>Correo a varios pacientes</Button> : null}
          </span>
        </div>
      </Card>

      {/* Vistas y chips por tipo */}
      <div className="flex flex-col gap-3">
        <div className="flex rounded-full border border-line bg-surface p-1 self-start overflow-x-auto max-w-full" role="tablist" aria-label="Vista">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => {
                setView(v.key);
                setTypeFilter("");
              }}
              className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium", view === v.key ? "bg-accent-strong text-white dark:text-canvas" : "text-ink-2 hover:text-ink")}
            >
              {v.label}
              {status === "ready" ? <span className={cn("text-xs tabular-nums", view === v.key ? "opacity-80" : "text-ink-3")}>{viewCount(v.key)}</span> : null}
            </button>
          ))}
        </div>
        {typeCounts.size > 1 ? (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Filtrar por tipo">
            <Chip label="Todas" count={inView.length} selected={!typeFilter} onClick={() => setTypeFilter("")} />
            {(Object.keys(TASK_TYPES) as TaskTypeKey[])
              .filter((k) => typeCounts.get(k))
              .map((k) => (
                <Chip key={k} label={TASK_TYPES[k].plural} icon={TYPE_ICON[k]} count={typeCounts.get(k)} selected={typeFilter === k} onClick={() => setTypeFilter(typeFilter === k ? "" : k)} />
              ))}
          </div>
        ) : null}
      </div>

      {status === "loading" || !data ? (
        <Card><SkeletonRows rows={6} label="Cargando tareas" /></Card>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={ListChecks}
            title={
              view === "hechas"
                ? "Todavía no hay tareas hechas en los últimos 14 días"
                : view === "hoy"
                  ? scope === "mias"
                    ? "No tienes nada pendiente para hoy"
                    : "El equipo no tiene nada pendiente para hoy"
                  : "No hay tareas en esta vista"
            }
            description={view === "hechas" ? undefined : "Escribe una arriba y presiona Enter. Las automáticas aparecen solas cuando algo queda pendiente."}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) =>
            g.items.length === 0 && (g.key === "hechas" || !dragId || g.key === "vencidas") ? null : (
              <section
                key={g.key}
                aria-label={g.key === "hechas" ? "Hechas" : GROUP_LABEL[g.key as DueGroup]}
                onDragOver={(e) => {
                  if (!dragId || g.key === "vencidas" || g.key === "hechas") return;
                  e.preventDefault();
                  setOverGroup(g.key as DueGroup);
                }}
                onDragLeave={() => setOverGroup((o) => (o === g.key ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOverGroup(null);
                  const id = e.dataTransfer.getData("text/plain") || dragId;
                  setDragId(null);
                  if (id && g.key !== "hechas") void reschedule(id, g.key as DueGroup);
                }}
                className={cn("rounded-2xl transition-colors", overGroup === g.key && "bg-accent-soft/60 ring-2 ring-accent")}
              >
                <h2 className={cn("mb-2 flex items-center gap-2 px-1 text-sm font-semibold", g.key === "vencidas" ? "text-danger" : "text-ink-2")}>
                  {g.key === "hechas" ? "Hechas (últimos 14 días)" : GROUP_LABEL[g.key as DueGroup]}
                  <span className="rounded-full bg-surface-2 px-2 text-xs tabular-nums text-ink-3">{g.items.length}</span>
                  {dragId && g.key !== "vencidas" && g.key !== "hechas" ? <span className="text-xs font-normal text-accent-strong">Suelta aquí</span> : null}
                </h2>
                {g.items.length ? (
                  <Card padded={false} className="overflow-hidden">
                    <ul className="zs-stagger divide-y divide-line">
                      {g.items.map((t, i) => (
                        <TaskRow
                          key={t.id}
                          t={t}
                          index={i}
                          now={now}
                          showAssignee={scope === "equipo"}
                          completing={completing.includes(t.id)}
                          onToggle={(done) => void setDone(t, done)}
                          onOpen={() => (t.isBatch ? setBatchId(t.id) : setPanel({ open: true, task: t }))}
                          onDragStart={() => setDragId(t.id)}
                          onDragEnd={() => {
                            setDragId(null);
                            setOverGroup(null);
                          }}
                        />
                      ))}
                    </ul>
                  </Card>
                ) : (
                  <div className="rounded-2xl border-2 border-dashed border-accent/50 px-4 py-4 text-center text-sm text-ink-2">Suelta para mover a “{GROUP_LABEL[g.key as DueGroup]}”</div>
                )}
              </section>
            ),
          )}
          {view !== "hechas" && view !== "todas" ? (
            <p className="text-center text-xs text-ink-3">Arrastra una tarea a otro grupo para reprogramarla. En “Todas” también ves las de más adelante y sin fecha.</p>
          ) : null}
        </div>
      )}

      <TaskPanel
        open={panel.open}
        task={panel.task}
        // «Más opciones» parte con lo que ya se escribió.
        defaults={parsed ? { title: parsed.title, type: parsed.type, date: parsed.date ?? "", time: parsed.date ? parsed.time ?? "" : "" } : undefined}
        team={data?.team ?? []}
        canLinkPatients={Boolean(data?.can.batch)}
        tasks={tasks}
        onChanged={() => void load(true)}
        onClose={() => setPanel({ open: false, task: null })}
        onSaved={(message, undo) => {
          if (!panel.task) {
            setText("");
            setFix(NO_FIX);
          }
          setPanel({ open: false, task: null });
          toast({ tone: "success", message, action: undo ? { label: "Deshacer", onClick: async () => { await undo(); reload(); } } : undefined });
          reload();
        }}
      />
      <BatchPanel taskId={batchId} onClose={() => setBatchId(null)} onChanged={reload} />
      <NewBatchPanel
        open={newBatch}
        onClose={() => setNewBatch(false)}
        onCreated={(id) => {
          setNewBatch(false);
          reload();
          setBatchId(id);
        }}
      />
    </div>
  );
}

function TaskRow({
  t,
  index,
  now,
  showAssignee,
  completing,
  onToggle,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  t: Task;
  index: number;
  now: Date;
  showAssignee: boolean;
  completing: boolean;
  onToggle: (done: boolean) => void;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const Icon = TYPE_ICON[t.type as TaskTypeKey] ?? TYPE_ICON.OTHER;
  const done = t.status === "DONE" || completing;
  const overdue = !done && dueGroup(t.dueAt, t.dueHasTime, now) === "vencidas";
  const draggable = t.status === "OPEN" && !completing;
  return (
    <li
      style={{ ["--i" as string]: Math.min(index, 12) }}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", t.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "group flex items-center gap-1 pr-3 sm:pl-1 transition-[opacity,background-color] duration-slow",
        completing && "bg-success-soft/40 opacity-60",
        draggable && "cursor-grab active:cursor-grabbing",
      )}
    >
      <span
        aria-hidden
        title="Arrastra para reprogramar"
        className={cn("hidden h-11 w-5 shrink-0 items-center justify-center text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 sm:flex", !draggable && "invisible")}
      >
        <GripVertical className="h-4 w-4" />
      </span>
      <CompleteToggle checked={done} onChange={onToggle} label={done ? `Abrir de nuevo: ${t.title}` : `Marcar como hecha: ${t.title}`} />
      <button type="button" draggable={false} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
        <Icon className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[15px] font-medium", done ? "text-ink-3 line-through decoration-ink-3/60" : "text-ink")}>{t.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
            {t.origin === "AUTOMATIC" ? (
              <span className="inline-flex items-center gap-1 text-accent-strong"><Zap className="h-3 w-3" aria-hidden />Automática</span>
            ) : null}
            {t.progress ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${(t.progress.done / Math.max(1, t.progress.total)) * 100}%` }} />
                </span>
                <span className="tabular-nums">{t.progress.done}/{t.progress.total}</span>
              </span>
            ) : null}
            {t.reviewRequestedAt && t.status === "OPEN" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#fdf3e1] px-2 py-0.5 font-medium text-[#a14806]"><Eye className="h-3 w-3" aria-hidden />En revisión</span>
            ) : null}
            {t.subtasks ? (
              <span className="inline-flex items-center gap-1.5" title="Pasos hechos">
                <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${(t.subtasks.done / Math.max(1, t.subtasks.total)) * 100}%` }} />
                </span>
                <span className="tabular-nums">{t.subtasks.done}/{t.subtasks.total}</span>
              </span>
            ) : null}
            {t.timerStartedAt ? (
              <span className="inline-flex items-center gap-1 text-danger"><Timer className="h-3 w-3" aria-hidden />en curso</span>
            ) : null}
            {t.commentCount ? (
              <span className="inline-flex items-center gap-1 text-ink-3" title="Comentarios"><MessageSquare className="h-3 w-3" aria-hidden />{t.commentCount}</span>
            ) : null}
            {t.patient ? <span className="rounded-full bg-surface-2 px-2 py-0.5">{t.patient.name}</span> : null}
            {t.lead ? <span className="rounded-full bg-surface-2 px-2 py-0.5">{t.lead.name}</span> : null}
            {t.tags.slice(0, 2).map((tag) => (
              <span key={tag} className="rounded-full border border-line px-2 py-0.5 text-ink-3">{tag}</span>
            ))}
            {showAssignee ? <span className="text-ink-3">· {assigneeLabel(t)}</span> : null}
          </span>
        </span>
        <span className={cn("shrink-0 text-right text-sm tabular-nums", overdue ? "font-semibold text-danger" : "text-ink-2")}>
          {t.status === "DONE" && t.completedAt ? dueLabel({ dueAt: t.completedAt, dueHasTime: true }, now) : dueLabel(t, now)}
        </span>
      </button>
    </li>
  );
}

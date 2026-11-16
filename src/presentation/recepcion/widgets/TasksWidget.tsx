"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Flag, Plus } from "lucide-react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import { chileDay } from "@/lib/tasks/dates";
import { api, assigneeLabel, dueLabel, type TareasData, type Task } from "@/presentation/tareas/shared";
import { SkeletonRows } from "@/presentation/ui/zs";
import { toast } from "@/presentation/ui/toast";
import { useClinicEvents } from "../useClinicEvents";
import { WidgetBody, WidgetEmpty } from "./shared";

type Filter = WidgetOptions["tasks"]["filter"];
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "today", label: "Hoy" },
  { id: "overdue", label: "Atrasadas" },
  { id: "done", label: "Completadas" },
];
const PRIORITY_ORDER = { HIGH: 0, NORMAL: 1, LOW: 2 } as const;

/** Tareas: lo de hoy, lo atrasado y lo hecho; completar con un toque y crear escribiendo. */
export default function TasksWidget({ options }: { options: WidgetOptions["tasks"] }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<Filter>(options.filter);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => setFilter(options.filter), [options.filter]);

  const load = useCallback(async () => {
    try {
      const res = await api<{ data: TareasData }>("/api/tareas");
      setTasks(res.data.tasks);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useClinicEvents(["tasks", "appointments", "cash"], () => void load(), 60_000);

  const now = new Date();
  const today = chileDay(now);
  const { shown, counts } = useMemo(() => {
    const scoped = (tasks ?? []).filter((t) => options.scope === "team" || t.mine);
    const open = scoped.filter((t) => t.status === "OPEN");
    const dayOf = (t: Task) => (t.dueAt ? chileDay(new Date(t.dueAt)) : null);
    const overdue = open.filter((t) => { const d = dayOf(t); return d !== null && d < today; });
    const todayList = open.filter((t) => { const d = dayOf(t); return d === null || d <= today; });
    const done = scoped.filter((t) => t.status === "DONE");
    const pick = filter === "today" ? todayList : filter === "overdue" ? overdue : done;
    const sorted = [...pick].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9"));
    return { shown: sorted.slice(0, 40), counts: { today: todayList.length, overdue: overdue.length, done: done.length } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, filter, options.scope, today]);

  const toggle = async (t: Task) => {
    const next = t.status === "DONE" ? "OPEN" : "DONE";
    setTasks((list) => list?.map((x) => (x.id === t.id ? { ...x, status: next } : x)) ?? null);
    try {
      await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { status: next } });
      if (next === "DONE") toast("Tarea completada", { undo: () => void toggle({ ...t, status: "DONE" }) });
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudo cambiar la tarea.");
    } finally {
      void load();
    }
  };

  const setPriority = async (t: Task) => {
    const next = t.priority === "HIGH" ? "NORMAL" : "HIGH";
    setTasks((list) => list?.map((x) => (x.id === t.id ? { ...x, priority: next } : x)) ?? null);
    await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { priority: next } }).catch(() => void load());
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      await api("/api/tareas", { method: "POST", json: { text: text.trim() } });
      setText("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo crear la tarea.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition ${filter === f.id ? "border-[#0d1b2a] bg-[#0d1b2a] text-white" : "border-white/80 bg-white/70 text-slate-600 hover:border-[#50c9d5]"}`}>
            {f.label}
            <span className={`rounded-full px-1.5 text-[11px] ${filter === f.id ? "bg-white/20" : f.id === "overdue" && counts.overdue ? "bg-[var(--err-bg)] text-[var(--err-text)]" : "bg-white/80"}`}>{counts[f.id]}</span>
          </button>
        ))}
        <a href="/tareas" className="ml-auto text-[12.5px] font-medium text-[#17656c] hover:underline">Ver todas</a>
      </div>
      <form onSubmit={add} className="flex shrink-0 items-center gap-2 rounded-full border border-white/80 bg-white/70 pl-3 pr-1 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)] focus-within:border-[#50c9d5]">
        <Plus className="h-4 w-4 shrink-0 text-slate-500" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nueva tarea: “Llamar a Juan mañana a las 10”" aria-label="Nueva tarea" className="h-9 min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-500" />
        {text.trim() ? <button type="submit" disabled={saving} className="h-7 rounded-full bg-[#50c9d5] px-3 text-[12.5px] font-medium text-[#080b04] disabled:opacity-50">Agregar</button> : null}
      </form>
      {error && !tasks ? (
        <WidgetEmpty title="No pudimos cargar las tareas"><button type="button" className="font-medium text-[#17656c] underline" onClick={() => void load()}>Reintentar</button></WidgetEmpty>
      ) : !tasks ? (
        <SkeletonRows rows={3} />
      ) : !shown.length ? (
        <WidgetEmpty title={filter === "done" ? "Todavía no hay tareas completadas" : filter === "overdue" ? "Nada atrasado" : "Todo al día"} />
      ) : (
        <WidgetBody>
          <ul className="flex flex-col">
            {shown.map((t) => {
              const done = t.status === "DONE";
              const late = !done && t.dueAt && chileDay(new Date(t.dueAt)) < today;
              return (
                <li key={t.id} className="group flex items-center gap-2.5 border-b border-[rgba(13,27,42,.07)] py-2 last:border-0">
                  <button type="button" role="checkbox" aria-checked={done} aria-label={done ? `Reabrir: ${t.title}` : `Completar: ${t.title}`} onClick={() => void toggle(t)}
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition ${done ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]" : "border-slate-300 hover:border-[#50c9d5]"}`}>
                    {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                  </button>
                  <a href="/tareas" className="min-w-0 flex-1">
                    <span className={`block truncate text-[13.5px] font-medium ${done ? "text-slate-500 line-through" : "text-slate-900"}`}>{t.title}</span>
                    <span className={`block truncate text-[12px] ${late ? "font-medium text-[#b91c1c]" : "text-slate-500"}`}>
                      {[dueLabel(t, now), assigneeLabel(t), t.origin === "AUTOMATIC" ? "Automática" : null].filter(Boolean).join(" · ")}
                    </span>
                  </a>
                  {!done ? (
                    <button type="button" onClick={() => void setPriority(t)} aria-pressed={t.priority === "HIGH"} aria-label={t.priority === "HIGH" ? "Quitar prioridad alta" : "Marcar prioridad alta"} title={t.priority === "HIGH" ? "Prioridad alta" : "Marcar prioridad alta"}
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition ${t.priority === "HIGH" ? "bg-[var(--err-bg)] text-[#b91c1c]" : "text-slate-300 opacity-0 hover:text-slate-600 focus-visible:opacity-100 group-hover:opacity-100"}`}>
                      <Flag className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </WidgetBody>
      )}
    </div>
  );
}

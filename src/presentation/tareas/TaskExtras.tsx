"use client";

/**
 * Lo que una tarea tiene además de sus datos (CRM fase 1, desde Seedly "Tasks"): pasos (subtareas),
 * cronómetro con lo registrado y lo estimado, pedir revisión, y comentarios con @menciones que
 * avisan por la campana. Todo se guarda al tiro (no espera el botón Guardar del panel).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { CircleStop, Eye, EyeOff, Loader2, Play, Plus, Send, Trash2 } from "lucide-react";
import { cn } from "@/presentation/ui";
import { api, type Task, type TeamMember } from "./shared";

type Subtask = { id: string; label: string; done: boolean; doneAt: string | null };
type Comment = { id: string; body: string; mentions: string[]; createdAt: string; authorName: string; mine: boolean };

export function formatMinutes(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const COMMENT_TIME = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });

export default function TaskExtras({ task, team, onChanged }: { task: Task; team: TeamMember[]; onChanged: (t?: Task) => void }) {
  const [subtasks, setSubtasks] = useState<Subtask[] | null>(null);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setSubtasks(null);
    setComments(null);
    api<{ subtasks: Subtask[]; comments: Comment[] }>(`/api/tareas/${task.id}/detalle`)
      .then((d) => {
        if (!alive) return;
        setSubtasks(d.subtasks);
        setComments(d.comments);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "No se pudo cargar."));
    return () => {
      alive = false;
    };
  }, [task.id]);

  const open = task.status === "OPEN";

  return (
    <div className="flex flex-col gap-5">
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!task.isBatch ? <Subtasks taskId={task.id} items={subtasks} setItems={setSubtasks} onChanged={() => onChanged()} /> : null}
      <TimeAndReview task={task} open={open} onChanged={onChanged} />
      <Comments taskId={task.id} team={team} items={comments} setItems={setComments} onChanged={() => onChanged()} />
    </div>
  );
}

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</p>
      {aside}
    </div>
  );
}

function Subtasks({ taskId, items, setItems, onChanged }: { taskId: string; items: Subtask[] | null; setItems: (fn: (s: Subtask[] | null) => Subtask[] | null) => void; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const done = items?.filter((i) => i.done).length ?? 0;
  const total = items?.length ?? 0;

  const add = async () => {
    const label = text.trim();
    if (!label || busy) return;
    setBusy(true);
    try {
      const res = await api<{ item: Subtask }>(`/api/tareas/${taskId}/subtareas`, { method: "POST", json: { label } });
      setItems((s) => [...(s ?? []), res.item]);
      setText("");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item: Subtask) => {
    setItems((s) => s?.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)) ?? s);
    try {
      await api(`/api/tareas/${taskId}/subtareas/${item.id}`, { method: "PATCH", json: { done: !item.done } });
      onChanged();
    } catch {
      setItems((s) => s?.map((i) => (i.id === item.id ? item : i)) ?? s);
    }
  };

  const remove = async (item: Subtask) => {
    setItems((s) => s?.filter((i) => i.id !== item.id) ?? s);
    await api(`/api/tareas/${taskId}/subtareas/${item.id}`, { method: "DELETE" }).catch(() => setItems((s) => [...(s ?? []), item]));
    onChanged();
  };

  return (
    <section>
      <SectionTitle aside={total ? <span className="text-xs tabular-nums text-ink-3">{done}/{total}</span> : null}>Pasos</SectionTitle>
      {total ? (
        <div className="mb-2 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)]" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      ) : null}
      {items === null ? (
        <p className="text-sm text-ink-3">Cargando…</p>
      ) : (
        <ul className="flex flex-col">
          {items.map((i, k) => (
            <li key={i.id} className="zs-pop-item group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-surface-2" style={{ "--k": k } as CSSProperties}>
              <input type="checkbox" checked={i.done} onChange={() => void toggle(i)} aria-label={i.label} className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[rgb(var(--rd-accent-strong))]" />
              <span className={cn("min-w-0 flex-1 text-sm transition-colors duration-300", i.done ? "text-ink-3 line-through decoration-ink-3/60" : "text-ink")}>{i.label}</span>
              <button type="button" onClick={() => void remove(i)} aria-label={`Quitar el paso ${i.label}`} className="grid h-6 w-6 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover:opacity-100">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1 flex items-center gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
          }}
          maxLength={200}
          placeholder="Agregar un paso y Enter"
          aria-label="Nuevo paso"
          className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm outline-none placeholder:text-ink-3 focus:border-accent"
        />
        <button type="button" onClick={() => void add()} disabled={!text.trim() || busy} aria-label="Agregar paso" className="grid h-9 w-9 place-items-center rounded-xl text-ink-2 hover:bg-surface-2 disabled:opacity-40">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
        </button>
      </div>
    </section>
  );
}

/** Cronómetro (uno por persona) y "pedir revisión" (la tarea queda En revisión hasta que alguien la apruebe). */
function TimeAndReview({ task, open, onChanged }: { task: Task; open: boolean; onChanged: (t?: Task) => void }) {
  const [busy, setBusy] = useState<"timer" | "review" | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const running = task.timerStartedAt ? new Date(task.timerStartedAt).getTime() : null;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  const elapsed = running ? Math.max(0, Math.floor((tick - running) / 1000)) : 0;
  const clock = `${String(Math.floor(elapsed / 3600)).padStart(1, "0")}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const over = task.estimatedMinutes ? task.trackedMinutes > task.estimatedMinutes : false;

  const timer = async () => {
    setBusy("timer");
    try {
      const res = await api<{ item: Task }>(`/api/tareas/${task.id}/tiempo`, { method: "POST", json: { action: running ? "stop" : "start" } });
      onChanged(res.item);
    } finally {
      setBusy(null);
    }
  };

  const review = async () => {
    setBusy("review");
    try {
      const res = await api<{ item: Task }>(`/api/tareas/${task.id}`, { method: "PATCH", json: { reviewRequested: !task.reviewRequestedAt } });
      onChanged(res.item);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-line px-3 py-2.5">
        <SectionTitle>Tiempo</SectionTitle>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!open || busy !== null}
            onClick={() => void timer()}
            aria-label={running ? "Detener el cronómetro" : "Iniciar el cronómetro"}
            className={cn(
              "grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:scale-105 disabled:opacity-40",
              running ? "bg-danger text-white" : "bg-accent text-on-accent",
            )}
          >
            {busy === "timer" ? <Loader2 className="h-4 w-4 animate-spin" /> : running ? <CircleStop className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <div className="min-w-0 text-sm">
            {running ? (
              <p className="font-semibold tabular-nums text-ink">
                <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-danger align-middle" aria-hidden />
                {clock}
              </p>
            ) : null}
            <p className={cn("text-xs", over ? "font-medium text-[#a14806]" : "text-ink-2")}>
              {task.trackedMinutes ? `${formatMinutes(task.trackedMinutes)} registrados` : "Nada registrado"}
              {task.estimatedMinutes ? ` · de ${formatMinutes(task.estimatedMinutes)}` : ""}
            </p>
          </div>
        </div>
      </div>
      <div className="rounded-xl border border-line px-3 py-2.5">
        <SectionTitle>Revisión</SectionTitle>
        <button
          type="button"
          disabled={!open || busy !== null}
          onClick={() => void review()}
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium transition-colors disabled:opacity-40",
            task.reviewRequestedAt ? "bg-[#fdf3e1] text-[#a14806] hover:bg-[#fbe8c4]" : "bg-surface-2 text-ink hover:bg-line",
          )}
        >
          {busy === "review" ? <Loader2 className="h-4 w-4 animate-spin" /> : task.reviewRequestedAt ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {task.reviewRequestedAt ? "Quitar de revisión" : "Pedir revisión"}
        </button>
        <p className="mt-1 text-xs text-ink-3">{task.reviewRequestedAt ? "Espera el visto bueno: márcala como hecha para aprobarla." : "Para lo que necesita visto bueno antes de cerrarse."}</p>
      </div>
    </section>
  );
}

function Comments({ taskId, team, items, setItems, onChanged }: { taskId: string; team: TeamMember[]; items: Comment[] | null; setItems: (fn: (c: Comment[] | null) => Comment[] | null) => void; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ q: string; start: number } | null>(null);
  const [cursor, setCursor] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const byName = useMemo(() => new Map(team.map((m) => [m.name, m.id])), [team]);
  const options = useMemo(() => {
    if (!mention) return [];
    const q = mention.q.toLowerCase();
    return team.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 6);
  }, [mention, team]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [items?.length]);

  const detect = useCallback((value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = /(^|\s)@([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .'-]{0,30})$/.exec(before);
    // Solo mientras se escribe el nombre (no si ya hay dos espacios seguidos).
    if (m && !/\s{2}/.test(m[2])) setMention({ q: m[2], start: caret - m[2].length - 1 });
    else setMention(null);
    setCursor(0);
  }, []);

  const pick = (member: TeamMember) => {
    if (!mention) return;
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${member.name} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + member.name.length + 2;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    // Menciona a quien sigue nombrado con @ en el texto.
    const mentions = Array.from(byName.entries())
      .filter(([name]) => body.includes(`@${name}`))
      .map(([, id]) => id);
    setBusy(true);
    try {
      const res = await api<{ item: Comment }>(`/api/tareas/${taskId}/comentarios`, { method: "POST", json: { body, mentions } });
      setItems((c) => [...(c ?? []), res.item]);
      setText("");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && options.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => (c + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[cursor]);
        return;
      }
      if (e.key === "Escape") {
        setMention(null);
        return;
      }
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    }
  };

  /** "@Nombre" resaltado en los comentarios. */
  const render = (body: string) => {
    const names = team.map((m) => m.name).filter((n) => body.includes(`@${n}`));
    if (!names.length) return body;
    const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g");
    return body.split(re).map((part, i) => (part.startsWith("@") && names.includes(part.slice(1)) ? <b key={i} className="font-semibold text-accent-strong">{part}</b> : part));
  };

  return (
    <section>
      <SectionTitle>Comentarios</SectionTitle>
      {items === null ? (
        <p className="text-sm text-ink-3">Cargando…</p>
      ) : items.length ? (
        <ul ref={listRef} className="mb-2 flex max-h-[260px] flex-col gap-2 overflow-y-auto">
          {items.map((c, k) => (
            <li key={c.id} className={cn("zs-pop-item rounded-xl px-3 py-2", c.mine ? "bg-accent-mist/50" : "bg-surface-2")} style={{ "--k": Math.min(k, 8) } as CSSProperties}>
              <p className="flex items-baseline justify-between gap-2 text-xs text-ink-3">
                <b className="font-semibold text-ink-2">{c.authorName}</b>
                <span>{COMMENT_TIME.format(new Date(c.createdAt))}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{render(c.body)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-sm text-ink-3">Sin comentarios. Escribe @ para avisarle a alguien.</p>
      )}
      <div className="relative">
        <textarea
          ref={ref}
          rows={2}
          value={text}
          maxLength={2000}
          onChange={(e) => {
            setText(e.target.value);
            detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => window.setTimeout(() => setMention(null), 150)}
          placeholder="Escribe un comentario · @ para mencionar · Ctrl+Enter para enviar"
          aria-label="Nuevo comentario"
          className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 pr-11 text-sm outline-none placeholder:text-ink-3 focus:border-accent"
        />
        <button type="button" onClick={() => void send()} disabled={!text.trim() || busy} aria-label="Enviar comentario" className="absolute bottom-2.5 right-2 grid h-7 w-7 place-items-center rounded-lg bg-accent text-on-accent transition-transform hover:scale-105 disabled:opacity-40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </button>
        {mention && options.length ? (
          <ul role="listbox" aria-label="Mencionar a" className="zs-glass-strong zs-pop-menu absolute bottom-[calc(100%+6px)] left-0 z-30 w-60 rounded-xl p-1" style={{ "--oy": "100%" } as CSSProperties}>
            {options.map((m, i) => (
              <li key={m.id} role="option" aria-selected={i === cursor}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(m);
                  }}
                  className={cn("w-full truncate rounded-lg px-2.5 py-1.5 text-left text-sm", i === cursor ? "bg-white text-ink" : "text-ink-2 hover:bg-white")}
                >
                  @{m.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

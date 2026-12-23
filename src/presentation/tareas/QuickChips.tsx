"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, Clock, X } from "lucide-react";
import { DateField } from "@/presentation/ui/DateField";
import { cn } from "@/presentation/ui";
import { TASK_TYPES, type TaskTypeKey } from "@/lib/tasks/catalog";
import { addDays } from "@/lib/tasks/dates";
import { TYPE_ICON, dueLabel } from "./shared";

export type QuickValue = { date: string | null; time: string | null; type: TaskTypeKey };

/** Lo que Zensya entendió al escribir: cada etiqueta se cambia o se quita con un clic antes de guardar. */
export default function QuickChips({
  value,
  today,
  now,
  onChange,
  onKeepDate,
  onKeepTime,
}: {
  value: QuickValue;
  today: string;
  now: Date;
  onChange: (patch: Partial<QuickValue>) => void;
  /** «No era una fecha»: el texto vuelve al título. */
  onKeepDate: () => void;
  onKeepTime: () => void;
}) {
  const [open, setOpen] = useState<null | "date" | "time" | "type">(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      // El calendario se dibuja aparte, sobre la página.
      if (!box.current?.contains(t) && !t.closest?.("[role=dialog],[role=listbox],[role=grid]")) setOpen(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const dayText = value.date ? dueLabel({ dueAt: `${value.date}T15:00:00Z`, dueHasTime: false }, now) : "";
  const TypeIcon = TYPE_ICON[value.type];
  const option = "flex min-h-[36px] w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-ink hover:bg-surface-2";
  const chip = (key: "date" | "time" | "type", icon: React.ReactNode, label: string, title: string) => (
    <button
      type="button"
      onClick={() => setOpen(open === key ? null : key)}
      aria-expanded={open === key}
      aria-label={`${title}: ${label}. Cambiar`}
      className={cn("inline-flex h-7 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-xs font-semibold text-accent-strong transition hover:bg-accent hover:text-white", open === key && "bg-accent text-white")}
    >
      {icon}
      {label}
      <ChevronDown className="h-3 w-3 opacity-70" aria-hidden />
    </button>
  );
  const pick = (patch: Partial<QuickValue>) => {
    onChange(patch);
    setOpen(null);
  };

  return (
    <span ref={box} className="relative inline-flex flex-wrap items-center gap-1.5">
      <span>Entendimos:</span>
      {value.date ? chip("date", <CalendarDays className="h-3.5 w-3.5" aria-hidden />, dayText, "Día") : null}
      {value.time ? chip("time", <Clock className="h-3.5 w-3.5" aria-hidden />, value.time, "Hora") : null}
      {value.type !== "OTHER" ? chip("type", <TypeIcon className="h-3.5 w-3.5" aria-hidden />, TASK_TYPES[value.type].label, "Tipo") : null}
      {open ? (
        <span className="zs-glass-strong absolute left-0 top-9 z-30 flex w-64 flex-col gap-1 rounded-2xl p-2">
          {open === "date" ? (
            <>
              {[0, 1, 7].map((n) => (
                <button key={n} type="button" className={option} onClick={() => pick({ date: addDays(today, n) })}>
                  {n === 0 ? "Hoy" : n === 1 ? "Mañana" : "En una semana"}
                </button>
              ))}
              <span className="px-1 py-1"><DateField value={value.date ?? ""} onChange={(v) => v && pick({ date: v })} allowClear={false} /></span>
              <button type="button" className={cn(option, "text-ink-2")} onClick={() => { onKeepDate(); setOpen(null); }}><X className="h-3.5 w-3.5" aria-hidden />Quitar el día</button>
            </>
          ) : open === "time" ? (
            <>
              <label className="flex items-center justify-between gap-2 px-3 py-1 text-sm text-ink">
                Hora
                <input type="time" defaultValue={value.time ?? ""} step={300} onChange={(e) => e.target.value && onChange({ time: e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" />
              </label>
              {value.time ? (
                <button type="button" className={option} onClick={() => pick({ time: swapHalf(value.time!) })}>Era a las {swapHalf(value.time)}</button>
              ) : null}
              <button type="button" className={cn(option, "text-ink-2")} onClick={() => { onKeepTime(); setOpen(null); }}><X className="h-3.5 w-3.5" aria-hidden />Quitar la hora</button>
            </>
          ) : (
            (Object.keys(TASK_TYPES) as TaskTypeKey[]).map((k) => {
              const Icon = TYPE_ICON[k];
              return (
                <button key={k} type="button" className={cn(option, k === value.type && "font-semibold text-accent-strong")} onClick={() => pick({ type: k })}>
                  <Icon className="h-3.5 w-3.5" aria-hidden />{k === "OTHER" ? "Sin tipo" : TASK_TYPES[k].label}
                </button>
              );
            })
          )}
        </span>
      ) : null}
    </span>
  );
}

/** 08:00 ↔ 20:00 */
function swapHalf(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${String((h + 12) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

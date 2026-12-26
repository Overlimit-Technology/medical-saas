"use client";

/**
 * Selector de fecha de Zensya: se elige en un calendario, nunca se escribe a mano. «Hoy» va primero,
 * con accesos rápidos (mañana, en una semana). El valor es "AAAA-MM-DD" (o "AAAA-MM-DDTHH:mm" con
 * `withTime`), igual que el input nativo, para cambiar un campo sin tocar la lógica de quien lo usa.
 */
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { cn } from "./cn";
import { useDismiss } from "./useDismiss";

const WEEKDAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const SLOTS = Array.from({ length: 29 }, (_, i) => {
  const minutes = 7 * 60 + i * 30; // 07:00 … 21:00
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

function parts(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}

/** Lunes = 0 … domingo = 6 para la primera celda de un mes. */
function leadingBlanks(y: number, m: number) {
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = domingo
  return (dow + 6) % 7;
}

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function monthLabel(y: number, m: number) {
  return new Date(Date.UTC(y, m - 1, 1, 12)).toLocaleDateString("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
}

function dayLabel(date: string, today: string) {
  if (!date) return "";
  if (date === today) return "Hoy";
  if (date === addDaysToDateString(today, 1)) return "Mañana";
  const { y, m, d } = parts(date);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-CL", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export type DateFieldProps = {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Permite dejar la fecha vacía (botón «Quitar»). */
  allowClear?: boolean;
  /** Agrega la hora (botones de 30 en 30 minutos) y guarda "AAAA-MM-DDTHH:mm". */
  withTime?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
};

export function DateField({ value, onChange, min, max, placeholder = "Elegir fecha", disabled, allowClear = true, withTime, invalid, id, className, ...aria }: DateFieldProps) {
  const today = chileDateString(new Date());
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const datePart = value.slice(0, 10);
  const timePart = withTime && value.length >= 16 ? value.slice(11, 16) : "";
  const [view, setView] = useState(() => {
    const base = datePart || today;
    const { y, m } = parts(base);
    return { y, m };
  });
  useDismiss(open, () => setOpen(false), ref);

  const cells = useMemo(() => {
    const blanks = Array.from({ length: leadingBlanks(view.y, view.m) }, () => null as string | null);
    const days = Array.from({ length: daysInMonth(view.y, view.m) }, (_, i) => {
      const d = i + 1;
      return `${view.y}-${String(view.m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    });
    return [...blanks, ...days];
  }, [view]);

  function emit(date: string, time = timePart) {
    if (!date) return onChange("");
    onChange(withTime ? `${date}T${time || "09:00"}` : date);
  }
  function shift(months: number) {
    setView((v) => {
      const total = v.y * 12 + (v.m - 1) + months;
      return { y: Math.floor(total / 12), m: (total % 12) + 1 };
    });
  }
  function pick(date: string) {
    emit(date);
    if (!withTime) setOpen(false);
  }
  function quick(date: string) {
    const { y, m } = parts(date);
    setView({ y, m });
    emit(date);
    if (!withTime) setOpen(false);
  }

  const shown = datePart ? dayLabel(datePart, today) : "";
  const quickOptions: Array<[string, string]> = [
    ["Hoy", today],
    ["Mañana", addDaysToDateString(today, 1)],
    ["En 1 semana", addDaysToDateString(today, 7)],
  ];

  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        id={id}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={aria["aria-label"]}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-xl border bg-white/70 px-3.5 text-left text-[15px] text-ink shadow-[inset_0_1px_2px_rgba(13,27,42,.06)] outline-none transition duration-200 hover:bg-white/85 focus:border-accent focus:bg-white focus:ring-[3px] focus:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-60",
          invalid ? "border-danger" : "border-field",
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
        <span className={cn("block flex-1 truncate first-letter:uppercase", !datePart && "text-slate-500")}>
          {shown || placeholder}
          {timePart ? <span className="text-ink-2"> · {timePart}</span> : null}
        </span>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Elegir fecha"
          className="zs-in absolute left-0 z-50 mt-2 w-[min(320px,calc(100vw-32px))] rounded-2xl border border-line bg-surface p-3 shadow-[0_18px_40px_-18px_rgba(13,27,42,.45)]"
          style={{ "--k": 0 } as CSSProperties}
        >
          <div className="flex flex-wrap gap-1.5">
            {quickOptions.map(([label, date]) => (
              <button
                key={label}
                type="button"
                onClick={() => quick(date)}
                className={cn(
                  "h-8 rounded-full border px-3 text-[13px] font-semibold transition",
                  datePart === date ? "border-accent bg-accent text-white" : "border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-accent-strong",
                )}
              >
                {label}
              </button>
            ))}
            {allowClear && datePart ? (
              <button type="button" onClick={() => { emit(""); setOpen(false); }} className="ml-auto inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] text-ink-3 hover:text-danger">
                <X className="h-3.5 w-3.5" aria-hidden /> Quitar
              </button>
            ) : null}
          </div>

          <div className="mt-3 flex items-center justify-between">
            <button type="button" aria-label="Mes anterior" onClick={() => shift(-1)} className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <p className="font-display text-[14px] font-bold first-letter:uppercase text-ink">{monthLabel(view.y, view.m)}</p>
            <button type="button" aria-label="Mes siguiente" onClick={() => shift(1)} className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-3">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((date, i) =>
              date === null ? (
                <span key={`b${i}`} />
              ) : (
                <button
                  key={date}
                  type="button"
                  disabled={(min && date < min) || (max && date > max) ? true : false}
                  onClick={() => pick(date)}
                  aria-pressed={date === datePart}
                  className={cn(
                    "grid h-9 place-items-center rounded-full text-[13.5px] tabular-nums transition disabled:cursor-not-allowed disabled:text-slate-300",
                    date === datePart ? "bg-accent font-bold text-white" : "text-ink hover:bg-surface-2",
                    date === today && date !== datePart && "ring-1 ring-accent",
                  )}
                >
                  {parts(date).d}
                </button>
              ),
            )}
          </div>

          {withTime ? (
            <div className="mt-3 border-t border-line pt-3">
              <p className="mb-2 text-[12px] font-semibold text-ink-3">Hora</p>
              <div className="grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto">
                {SLOTS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    disabled={!datePart}
                    onClick={() => emit(datePart, slot)}
                    className={cn(
                      "h-8 rounded-lg border text-[13px] tabular-nums transition disabled:opacity-40",
                      timePart === slot ? "border-accent bg-accent text-white" : "border-line text-ink-2 hover:border-accent",
                    )}
                  >
                    {slot}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setOpen(false)} className="mt-3 h-9 w-full rounded-full bg-accent text-[13px] font-semibold text-white hover:bg-accent-strong">
                Listo
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

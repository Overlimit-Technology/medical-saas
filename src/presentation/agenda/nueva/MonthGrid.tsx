"use client";

import { cn } from "@/presentation/ui";
import { addDays, dayNumber, sameMonth } from "./time";
import type { AgendaAppointment } from "./types";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Mes: cuántas citas tiene cada día y cuántas faltan por confirmar. Clic en un día abre su vista día. */
export default function MonthGrid({
  gridStart,
  month,
  todayStr,
  items,
  onPickDay,
}: {
  gridStart: string;
  month: string;
  todayStr: string;
  items: AgendaAppointment[];
  onPickDay: (date: string) => void;
}) {
  const byDay = new Map<string, AgendaAppointment[]>();
  items.forEach((a) => {
    const d = a.startAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(a.startAt)) : "";
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
  });
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="grid grid-cols-7 border-b border-line bg-surface-2/60">
        {WEEKDAYS.map((w) => (
          <div key={w} className="px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-ink-3">{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const list = (byDay.get(d) ?? []).filter((a) => a.status !== "CANCELLED");
          const pending = list.filter((a) => a.status === "SCHEDULED").length;
          const inMonth = sameMonth(d, month);
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPickDay(d)}
              className={cn(
                "flex min-h-[84px] flex-col items-start gap-1 border-b border-r border-line p-2 text-left transition-colors hover:bg-surface-2 sm:min-h-[104px]",
                !inMonth && "bg-surface-2/40 text-ink-3",
              )}
              aria-label={`${d}: ${list.length} citas${pending ? `, ${pending} por confirmar` : ""}`}
            >
              <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold", d === todayStr ? "bg-accent text-on-accent" : inMonth ? "text-ink" : "text-ink-3")}>
                {dayNumber(d)}
              </span>
              {list.length ? <span className="text-xs text-ink-2">{list.length} {list.length === 1 ? "cita" : "citas"}</span> : null}
              {pending ? <span className="rounded-full bg-warning-soft px-1.5 text-2xs font-semibold text-warning">{pending} por confirmar</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

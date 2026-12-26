"use client";

import { useMemo, useState } from "react";
import { cap, dayParts, formatDay, pick, type Slot } from "./shared";

/** Primero el día, después la hora. Solo aparecen los días que tienen horas libres. */
export default function SlotPicker({ slots, onPick, nameOf }: { slots: Slot[]; onPick: (slot: Slot) => void; /** Si las horas son de varias personas, de quién es cada una. */ nameOf?: (slot: Slot) => string | null }) {
  const days = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots) map.set(s.date, [...(map.get(s.date) ?? []), s]);
    return Array.from(map.entries());
  }, [slots]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [date, list] = days.find(([d]) => d === chosen) ?? days[0] ?? [];
  if (!date || !list) return null;
  const parts = [
    { label: "Mañana", slots: list.filter((s) => s.time < "13:00") },
    { label: "Tarde", slots: list.filter((s) => s.time >= "13:00") },
  ].filter((p) => p.slots.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="group" aria-label="Día">
        {days.map(([d, free]) => {
          const p = dayParts(d);
          return (
            <button key={d} type="button" aria-pressed={d === date} aria-label={`${cap(formatDay(d))}, ${free.length === 1 ? "1 hora libre" : `${free.length} horas libres`}`} onClick={() => setChosen(d)} className={`${pick(d === date)} !px-3 !py-2 min-w-[68px] shrink-0 !text-center`}>
              <span className="block text-[13px] text-ink-2">{p.weekday}</span>
              <span className="block text-[19px] font-semibold leading-tight text-ink">{p.day}</span>
              <span className="block text-[13px] text-ink-2">{p.month}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[15px] font-medium text-ink">{cap(formatDay(date))}</p>
      {parts.map((part) => (
        <div key={part.label}>
          <p className="text-[13px] font-medium text-ink-2">{part.label}</p>
          <div className={`mt-2 grid gap-2 ${nameOf ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-4 sm:grid-cols-6"}`}>
            {part.slots.map((s) => {
              const name = nameOf?.(s);
              return (
                <button key={`${s.doctorId}-${s.startAt}`} type="button" onClick={() => onPick(s)} className={`${pick(false)} !px-2 !py-2.5 !text-center`}>
                  <span className="block text-[15px] font-semibold text-ink">{s.time}</span>
                  {name ? <span className="block truncate text-[13px] text-ink-2">{name}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

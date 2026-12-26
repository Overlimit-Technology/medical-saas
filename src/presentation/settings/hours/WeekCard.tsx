"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { DAY_NAMES, WEEK_ORDER, dayRange, describeWeek, mainHours, type DayHours, type WeekHours } from "@/lib/clinic/hours";
import { useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui";
import { SettingCard, TimeSelect } from "../kit";

const LETTER = ["D", "L", "M", "M", "J", "V", "S"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const same = (a: DayHours | null, b: DayHours | null) => a?.open === b?.open && a?.close === b?.close;

type WeekProps = { week: WeekHours; onChange: (w: WeekHours) => void; disabled?: boolean };

/** Los días y las horas de la clínica. */
export default function WeekCard({ week, onChange, disabled }: WeekProps) {
  const closed = WEEK_ORDER.filter((d) => !week[d]);
  return (
    <SettingCard title="¿Qué días atiendes?" hint="Toca un día para encenderlo o apagarlo. Los apagados no reciben citas.">
      <WeekFields week={week} onChange={onChange} disabled={disabled} from="Abres a las" to="y cierras a las" />
      <p className="rounded-2xl bg-accent-soft px-4 py-3 text-[14.5px] leading-relaxed text-ink" aria-live="polite">
        Atiendes <b className="font-semibold">{describeWeek(week)}</b>.{closed.length ? ` Cerrado: ${dayRange(closed)}.` : ""}
      </p>
    </SettingCard>
  );
}

/** Qué días se atiende y a qué horas: un horario para todos los días y, si hace falta, uno distinto para alguno. */
export function WeekFields({ week, onChange, disabled, from, to, closed = [] }: WeekProps & { from: string; to: string; /** Días en que la clínica no abre: no se pueden encender. */ closed?: number[] }) {
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const main = mainHours(week);
  const attended = WEEK_ORDER.filter((d) => week[d]);
  const exceptions = attended.filter((d) => !same(week[d], main));
  const set = (days: readonly number[], hours: DayHours | null) => onChange(week.map((h, i) => (days.includes(i) ? (hours ? { ...hours } : null) : h)));

  function toggle(d: number) {
    if (week[d] && attended.length === 1) return toast({ message: "Deja al menos un día de atención.", tone: "info" });
    set([d], week[d] ? null : main);
  }
  /** Si al mover una hora el cierre queda antes de la apertura, la otra se acomoda sola. */
  function hours(days: readonly number[], from: DayHours, patch: Partial<DayHours>) {
    const next = { ...from, ...patch };
    if (next.open >= next.close) {
      if (patch.open) next.close = next.open >= "23:00" ? "23:30" : `${String(Number(next.open.slice(0, 2)) + 1).padStart(2, "0")}:${next.open.slice(3)}`;
      else return toast({ message: "La hora de cierre tiene que ser después de la de apertura.", tone: "info" });
    }
    set(days, next);
  }
  function addException(d: number) {
    setPicking(false);
    const half = { open: main.open > "09:00" ? main.open : "09:00", close: "13:00" };
    set([d], half.open < half.close && !same(half, main) ? half : { open: main.open, close: `${String(Number(main.close.slice(0, 2)) - 1).padStart(2, "0")}:${main.close.slice(3)}` });
  }

  return (
    <>
      <div className="flex flex-wrap gap-2 max-sm:justify-between max-sm:gap-1" role="group" aria-label="Días de atención">
        {WEEK_ORDER.map((d) => (
          <button
            key={d}
            type="button"
            disabled={disabled || closed.includes(d)}
            aria-pressed={Boolean(week[d])}
            aria-label={cap(DAY_NAMES[d])}
            title={closed.includes(d) ? `La clínica no abre los ${DAY_NAMES[d]}${DAY_NAMES[d].endsWith("s") ? "" : "s"}` : cap(DAY_NAMES[d])}
            onClick={() => toggle(d)}
            className={cn(
              "grid h-12 w-12 place-items-center rounded-full border font-display text-[17px] font-bold outline-none transition duration-200 focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:opacity-60 max-sm:h-10 max-sm:w-10",
              week[d] ? "border-accent bg-accent text-on-accent" : "border-slate-200 bg-white text-ink-3 hover:border-accent hover:text-ink",
            )}
          >
            {LETTER[d]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15.5px] text-ink">
        <span className="flex items-center gap-3">
          {from}
          <TimeSelect label={from} value={main.open} disabled={disabled} onChange={(open) => hours(attended.filter((d) => same(week[d], main)), main, { open })} />
        </span>
        <span className="flex items-center gap-3">
          {to}
          <TimeSelect label={to} value={main.close} disabled={disabled} onChange={(close) => hours(attended.filter((d) => same(week[d], main)), main, { close })} />
        </span>
      </div>

      {exceptions.map((d) => (
        <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-2 zs-inset rounded-2xl px-4 py-3 text-[15.5px] text-ink">
          <b className="min-w-[90px] font-semibold max-sm:w-full">{cap(DAY_NAMES[d])}</b>
          de
          <TimeSelect label={`Apertura del ${DAY_NAMES[d]}`} value={week[d]!.open} disabled={disabled} onChange={(open) => hours([d], week[d]!, { open })} />
          a
          <TimeSelect label={`Cierre del ${DAY_NAMES[d]}`} value={week[d]!.close} disabled={disabled} onChange={(close) => hours([d], week[d]!, { close })} />
          <button type="button" disabled={disabled} onClick={() => set([d], main)} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium text-ink-2 hover:bg-white hover:text-ink max-sm:-ml-3 sm:ml-auto">
            <X className="h-4 w-4" aria-hidden /> Igual que los demás
          </button>
        </div>
      ))}

      {picking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[14.5px] text-ink-2">¿Qué día es distinto?</span>
          {attended.filter((d) => !exceptions.includes(d)).map((d) => (
            <button key={d} type="button" onClick={() => addException(d)} className="h-10 rounded-full border border-slate-200 bg-white px-4 text-[14.5px] font-medium text-ink transition hover:border-accent">
              {cap(DAY_NAMES[d])}
            </button>
          ))}
          <button type="button" onClick={() => setPicking(false)} className="h-10 px-2 text-[14px] text-ink-3 hover:text-ink">Cancelar</button>
        </div>
      ) : attended.length - exceptions.length > 1 && !disabled ? (
        <button type="button" onClick={() => setPicking(true)} className="inline-flex h-10 items-center gap-1.5 self-start rounded-full text-[14.5px] font-semibold text-accent-strong hover:underline">
          <Plus className="h-4 w-4" aria-hidden /> Un día tiene otro horario
        </button>
      ) : null}
    </>
  );
}

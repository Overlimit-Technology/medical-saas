"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarX2, ChevronLeft, ChevronRight, DoorOpen, Undo2 } from "lucide-react";
import { weekdayOf } from "@/lib/chileTime";
import type { WeekHours } from "@/lib/clinic/hours";
import { Button, IconButton, Input, cn } from "@/presentation/ui";
import { SettingCard } from "../kit";
import { closureBlock, dayInfo, daysBetween, longDay, monthName, rangeText, shortDay, upcoming, type DayInfo, type DayKind, type YearData } from "./calendar";

const HEAD = ["L", "M", "M", "J", "V", "S", "D"];
const REASONS = ["Vacaciones", "Aniversario", "Capacitación", "Mantención"];
const LOOK: Record<DayKind, string> = {
  open: "bg-white text-ink hover:border-accent",
  opened: "bg-accent-soft font-semibold text-accent-strong hover:border-accent",
  weekday: "text-ink-3/70 hover:border-slate-300",
  holiday: "bg-danger-soft font-semibold text-danger hover:border-danger",
  closure: "bg-warning-soft font-semibold text-warning hover:border-warning",
};

export type DayAction = { action: "close"; date: string; to?: string; name?: string } | { action: "work"; date: string } | { action: "clear"; date: string; to?: string };

/** Un mes a la vez: se toca un día y se dice qué pasa con él. Reemplaza las listas de feriados y cierres. */
export default function CalendarCard({ today, week, closedOnHolidays, years, onNeedYear, onAction, busy, canEdit }: { today: string; week: WeekHours; closedOnHolidays: boolean; years: Record<number, YearData>; onNeedYear: (y: number) => void; onAction: (a: DayAction) => Promise<boolean>; busy: boolean; canEdit: boolean }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  // Cerrar pide dos cosas: hasta cuándo y (si quieren) por qué.
  const [mode, setMode] = useState<"view" | "close" | "range">("view");
  const [reason, setReason] = useState("");

  const year = Number(month.slice(0, 4));
  const loaded = Boolean(years[year]);
  useEffect(() => {
    if (!loaded) onNeedYear(year);
  }, [loaded, year, onNeedYear]);

  const cells = useMemo(() => {
    const first = `${month}-01`;
    const blanks = (weekdayOf(first) + 6) % 7;
    const count = new Date(Date.UTC(year, Number(month.slice(5)), 0)).getUTCDate();
    return [...Array.from({ length: blanks }, () => null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  }, [month, year]);
  const soon = useMemo(() => upcoming(today, 120, week, closedOnHolidays, years).slice(0, 4), [today, week, closedOnHolidays, years]);

  function shift(n: number) {
    const d = new Date(Date.UTC(year, Number(month.slice(5)) - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  }
  function reset(date: string | null) {
    setPicked(date);
    setEnd(null);
    setMode("view");
    setReason("");
  }
  function pick(date: string) {
    if (mode === "range" && picked) return date >= picked ? setEnd(date) : reset(date);
    reset(date);
  }
  function show(date: string) {
    setMonth(date.slice(0, 7));
    reset(date);
  }
  async function act(a: DayAction) {
    if (await onAction(a)) {
      setMode("view");
      setEnd(null);
      setReason("");
    }
  }

  const info = picked ? dayInfo(picked, week, closedOnHolidays, years) : null;
  const inRange = (d: string) => Boolean(picked && end && d >= picked && d <= end);

  return (
    <SettingCard title="¿Hay un día distinto?" hint={canEdit ? "Tócalo en el calendario para cerrarlo o abrirlo. Sirve para vacaciones, un interferiado o un domingo especial." : "Los días que la clínica no atiende."}>
      {soon.length ? (
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span className="text-ink-2">Lo próximo cerrado:</span>
          {soon.map((s) => (
            <button key={s.from} type="button" onClick={() => show(s.from)} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-medium transition hover:brightness-95", s.kind === "holiday" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning")}>
              <b className="font-semibold">{s.from === s.to ? shortDay(s.from) : `${shortDay(s.from)} al ${shortDay(s.to)}`}</b> {s.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,392px)_minmax(0,1fr)]">
        <div>
          <div className="flex items-center justify-between">
            <IconButton icon={ChevronLeft} label="Mes anterior" variant="ghost" onClick={() => shift(-1)} disabled={month <= today.slice(0, 7)} />
            <p className="font-display text-[16px] font-bold text-ink first-letter:uppercase" aria-live="polite">{monthName(month)}</p>
            <IconButton icon={ChevronRight} label="Mes siguiente" variant="ghost" onClick={() => shift(1)} />
          </div>
          <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[12px] font-semibold text-ink-3" aria-hidden>
            {HEAD.map((h, i) => <span key={i}>{h}</span>)}
          </div>
          <div className={cn("mt-1 grid grid-cols-7 gap-1 transition-opacity", !loaded && "opacity-40")}>
            {cells.map((date, i) => {
              if (!date) return <span key={`b${i}`} />;
              const d = dayInfo(date, week, closedOnHolidays, years);
              const past = date < today;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={past || !loaded}
                  onClick={() => pick(date)}
                  aria-pressed={date === picked || inRange(date)}
                  aria-label={`${longDay(date)}: ${statusText(d)}`}
                  title={d.name ?? undefined}
                  className={cn(
                    "grid h-12 place-items-center rounded-xl border border-transparent text-[15px] tabular-nums outline-none transition focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:cursor-default max-sm:h-11",
                    past ? "text-slate-300" : LOOK[d.kind],
                    d.kind === "weekday" && !past && "line-through decoration-slate-300",
                    (date === picked || inRange(date)) && "!border-accent-strong ring-2 ring-accent-strong/25",
                  )}
                >
                  {Number(date.slice(8))}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-ink-2">
            <Legend className="border border-slate-200 bg-white" label="Atiendes" />
            <Legend className="bg-danger-soft" label="Feriado" />
            <Legend className="bg-warning-soft" label="Cerrado por ti" />
            <Legend className="border border-accent bg-accent-soft" label="Abierto por excepción" />
          </div>
        </div>

        <div className="flex min-h-[180px] flex-col justify-center zs-inset rounded-[20px] p-5">
          {info && picked ? (
            <DayPanel
              info={info}
              end={end}
              mode={mode}
              reason={reason}
              busy={busy}
              canEdit={canEdit}
              block={info.kind === "closure" ? closureBlock(picked, years) : null}
              setMode={(m) => { setMode(m); if (m !== "range") setEnd(null); }}
              setReason={setReason}
              onAction={act}
            />
          ) : (
            <p className="text-center text-[14.5px] text-ink-2">Toca un día del calendario para ver si atiendes y cambiarlo.</p>
          )}
        </div>
      </div>
    </SettingCard>
  );
}

const Legend = ({ className, label }: { className: string; label: string }) => (
  <span className="inline-flex items-center gap-1.5"><span className={cn("h-3.5 w-3.5 rounded-[5px]", className)} aria-hidden /> {label}</span>
);

/** «por vacaciones» si es uno de los motivos de la lista; «: Curso del equipo» si lo escribieron a mano. */
const becauseOf = (name: string | null) => (!name ? "" : REASONS.includes(name) ? ` por ${name.toLowerCase()}` : `: ${name}`);

function statusText(d: DayInfo) {
  if (d.kind === "open") return d.name ? `atiendes aunque es ${d.name}` : `atiendes de ${d.hours!.open} a ${d.hours!.close}`;
  if (d.kind === "opened") return `atiendes de ${d.hours!.open} a ${d.hours!.close}, por excepción`;
  if (d.kind === "holiday") return `cerrado por feriado, ${d.name}`;
  if (d.kind === "weekday") return "cerrado, ese día de la semana no atiendes";
  return `cerrado${becauseOf(d.name)}`;
}

function DayPanel({ info, end, mode, reason, busy, canEdit, block, setMode, setReason, onAction }: { info: DayInfo; end: string | null; mode: "view" | "close" | "range"; reason: string; busy: boolean; canEdit: boolean; block: { from: string; to: string } | null; setMode: (m: "view" | "close" | "range") => void; setReason: (v: string) => void; onAction: (a: DayAction) => Promise<void> }) {
  const { date } = info;
  const open = info.kind === "open" || info.kind === "opened";
  const long = block && block.from !== block.to ? block : null;

  if (mode === "range" && !end) {
    return (
      <div className="flex flex-col items-start gap-4">
        <div>
          <p className="font-display text-[18px] font-bold text-ink">Desde el {longDay(date)}</p>
          <p className="mt-1 text-[15px] text-ink-2">Ahora toca en el calendario el <b className="font-semibold text-ink">último día</b> que estará cerrado.</p>
        </div>
        <Button variant="secondary" onClick={() => setMode("view")}>Cancelar</Button>
      </div>
    );
  }
  if (mode === "close" || (mode === "range" && end)) {
    const to = mode === "range" && end ? end : date;
    const n = daysBetween(date, to);
    return (
      <div className="flex flex-col gap-4">
        <div>
          <p className="font-display text-[18px] font-bold text-ink">Cerrar {n === 1 ? `el ${longDay(date)}` : `del ${rangeText(date, to)}`}</p>
          <p className="mt-1 text-[14.5px] text-ink-2">{n === 1 ? "Nadie podrá tomar hora ese día." : `Son ${n} días. Nadie podrá tomar hora en ellos.`}</p>
        </div>
        <div>
          <p className="text-[14.5px] font-semibold text-ink">¿Por qué? <span className="font-normal text-ink-3">(opcional)</span></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(reason === r ? "" : r)} className={cn("h-10 rounded-full border px-3.5 text-[14px] font-medium transition", reason === r ? "border-accent bg-accent-soft text-accent-strong" : "border-slate-200 bg-white text-ink hover:border-accent")}>
                {r}
              </button>
            ))}
          </div>
          <Input className="mt-2" value={REASONS.includes(reason) ? "" : reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder="Otro motivo" aria-label="Otro motivo" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => void onAction({ action: "close", date, to: n > 1 ? to : undefined, name: reason.trim() || undefined })}>{n === 1 ? "Cerrar ese día" : `Cerrar ${n} días`}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setMode("view")}>Cancelar</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-4">
      <div>
        <p className="font-display text-[18px] font-bold text-ink first-letter:uppercase">{longDay(date)}</p>
        <p className="mt-1 text-[15px] text-ink-2">
          {info.kind === "open" ? <>Atiendes de {info.hours!.open} a {info.hours!.close}.{info.name ? ` Es feriado: ${info.name}.` : ""}</> : null}
          {info.kind === "opened" ? <>Atiendes de {info.hours!.open} a {info.hours!.close}, aunque {info.name ? `es feriado (${info.name})` : "normalmente ese día está cerrado"}.</> : null}
          {info.kind === "holiday" ? <>Cerrado por feriado: {info.name}.</> : null}
          {info.kind === "weekday" ? <>Cerrado. {info.name}.</> : null}
          {info.kind === "closure" ? <>Cerrado{becauseOf(info.name)}{long ? `, del ${rangeText(long.from, long.to)}` : ""}.</> : null}
        </p>
      </div>
      {!canEdit ? null : info.kind === "opened" ? (
        <Button variant="secondary" icon={Undo2} loading={busy} onClick={() => void onAction({ action: "clear", date })}>Volver a cerrarlo</Button>
      ) : open ? (
        <div className="flex flex-wrap gap-2">
          <Button icon={CalendarX2} onClick={() => setMode("close")}>Cerrar este día</Button>
          <Button variant="secondary" onClick={() => setMode("range")}>Cerrar varios días</Button>
        </div>
      ) : info.kind === "closure" ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Undo2} loading={busy} onClick={() => void onAction({ action: "clear", date })}>{long ? "Abrir solo este día" : "Quitar el cierre"}</Button>
          {long ? <Button variant="ghost" disabled={busy} onClick={() => void onAction({ action: "clear", date: long.from, to: long.to })}>Abrir los {daysBetween(long.from, long.to)} días</Button> : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button icon={DoorOpen} loading={busy} onClick={() => void onAction({ action: "work", date })}>Ese día sí atendemos</Button>
          <Button variant="secondary" onClick={() => setMode("range")}>Cerrar varios días</Button>
        </div>
      )}
    </div>
  );
}


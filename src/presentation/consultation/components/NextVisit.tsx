"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, Loader2, X } from "lucide-react";
import { ClinicalLockedClientError } from "@/data/consultations/ConsultationsRepository";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { FREQUENCIES, type Closure, type FreeDay } from "@/lib/clinical/closure";
import { Select } from "@/presentation/ui";
import type { VisitProps } from "../ConsultationViewModel";
import { TECHNIQUES_BY_SPECIALTY } from "../closure.options";
import { ui } from "../consultation.ui";
import { formatDay, formatLongDay, formatTime } from "../consultation.utils";
import { GrowArea, Optional } from "./SectionField";

const AFTER = [
  { days: 7, label: "1 semana" },
  { days: 14, label: "2 semanas" },
  { days: 28, label: "1 mes" },
  { days: 91, label: "3 meses" },
  { days: 182, label: "6 meses" },
];
const TOTALS = [5, 10, 15, 20];
const MINUTES = [15, 20, 30, 45, 60, 90, 120];
const HOURS_SHOWN = 8;

const today = () => chileDateString(new Date());
const dayName = (date: string) => formatDay(`${date}T15:00:00Z`);

/** Una lista de opciones cortas; toca de nuevo la elegida para quitarla. */
function Choices<T extends string | number>({ label, options, value, disabled, onPick }: { label: string; options: Array<{ value: T; label: string }>; value: T | null; disabled: boolean; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} disabled={disabled} onClick={() => onPick(o.value)} className={ui.option(value === o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Cuándo vuelve. Al elegir «2 semanas» se busca sola la hora libre más parecida a la de hoy, y se puede cambiar. Todo
 * queda agendado al firmar.
 */
export default function NextVisit({ appointmentId, state, actions, repo, readOnly }: VisitProps) {
  const { closure } = state;
  const { updateClosure } = actions;
  const [days, setDays] = useState<FreeDay[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [ownDate, setOwnDate] = useState("");
  const [asking, setAsking] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Si se cambia de idea antes de que responda, vale solo lo último que se pidió.
  const turn = useRef(0);
  useEffect(() => () => { turn.current += 1; }, []);

  const search = useCallback(
    async (next: Closure, from: string) => {
      const mine = ++turn.current;
      setSearching(true);
      setError(null);
      try {
        if (next.next === "plan") {
          const sessions = await repo.planSessions(appointmentId, { from, minutes: next.minutes, total: next.total, every: next.every });
          if (mine !== turn.current) return;
          updateClosure({ sessions });
          if (!sessions.length) setError("No hay horas libres en esas fechas. Prueba con otra frecuencia.");
          else if (sessions.length < next.total) setError(`Solo hay horas libres para ${sessions.length} de ${next.total} sesiones.`);
        } else {
          const { days: found, suggested } = await repo.freeSlots(appointmentId, { from, minutes: next.minutes });
          if (mine !== turn.current) return;
          setDays(found);
          updateClosure({ slot: suggested });
          if (!suggested) setError("No hay horas libres cerca de esa fecha. Prueba con otra.");
        }
      } catch (e) {
        if (mine === turn.current && !(e instanceof ClinicalLockedClientError)) setError(e instanceof Error ? e.message : "No se pudieron buscar horas libres.");
      } finally {
        if (mine === turn.current) setSearching(false);
      }
    },
    [appointmentId, repo, updateClosure],
  );

  const change = (values: Partial<Closure>, from: string) => {
    const next = { ...closure, ...values };
    updateClosure({ ...values, slot: null, sessions: [] });
    setPicking(false);
    void search(next, from);
  };
  const single = (after: number) => {
    setAsking(false);
    change({ next: "single", after }, addDaysToDateString(today(), after));
  };
  // La primera sesión respeta el descanso: dos por semana parte en tres días, no mañana.
  const plan = (values: Partial<Closure>) => {
    setAsking(false);
    const every = values.every ?? closure.every;
    change({ next: "plan", after: null, ...values }, addDaysToDateString(today(), every));
  };
  const clear = () => {
    turn.current += 1;
    setSearching(false);
    setAsking(false);
    setPicking(false);
    setError(null);
    updateClosure({ next: "none", after: null, slot: null, sessions: [] });
  };
  const fromOf = (c: Closure) => (c.next === "plan" ? addDaysToDateString(today(), c.every) : c.after !== null ? addDaysToDateString(today(), c.after) : ownDate || (c.slot ? chileDateString(new Date(c.slot.startAt)) : addDaysToDateString(today(), 1)));

  const techniques = TECHNIQUES_BY_SPECIALTY[state.bootstrap.attention.specialty];
  const isPlan = closure.next === "plan";

  return (
    <section id="next-visit" aria-labelledby="next-visit-title" className={`${ui.card} !p-4 scroll-mt-32`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="next-visit-title" className={ui.cardTitle}>¿Cuándo vuelve?</h2>
        {closure.next !== "none" && !readOnly ? (
          <button type="button" onClick={clear} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-[#4a5c6d] hover:bg-[#e8edf1] hover:text-[#0d1b2a]">
            <X size={13} aria-hidden /> No agendar
          </button>
        ) : null}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {AFTER.map((o) => (
          <button key={o.days} type="button" disabled={readOnly} aria-pressed={closure.next === "single" && closure.after === o.days} onClick={() => single(o.days)} className={ui.option(closure.next === "single" && closure.after === o.days)}>
            {o.label}
          </button>
        ))}
        <button type="button" disabled={readOnly} aria-expanded={asking} onClick={() => setAsking((v) => !v)} className={ui.option(closure.next === "single" && closure.after === null)}>Otra fecha</button>
        <button type="button" disabled={readOnly} aria-pressed={isPlan} onClick={() => (isPlan ? undefined : plan({}))} className={ui.option(isPlan)}>Varias sesiones</button>
      </div>

      {asking ? (
        <div className="mt-3">
          <label htmlFor="next-own-date" className={ui.label}>¿Desde qué día?</label>
          {/* Campo de fecha del navegador: dentro de una columna angosta el calendario propio quedaría cortado. */}
          <input
            id="next-own-date"
            type="date"
            autoFocus
            min={addDaysToDateString(today(), 1)}
            max={addDaysToDateString(today(), 365)}
            value={ownDate}
            onChange={(e) => {
              setOwnDate(e.target.value);
              if (e.target.validity.valid && e.target.value) change({ next: "single", after: null }, e.target.value);
            }}
            className={`${ui.input} mt-1.5`}
          />
        </div>
      ) : null}

      {isPlan ? (
        <div className="mt-3 flex flex-col gap-3">
          <div>
            <p className={`mb-1.5 ${ui.label}`}>¿Cuántas sesiones?</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Choices label="Cuántas sesiones" options={TOTALS.map((n) => ({ value: n, label: String(n) }))} value={closure.total} disabled={readOnly} onPick={(total) => plan({ total })} />
              <TotalInput value={closure.total} disabled={readOnly} onChange={(total) => plan({ total })} />
            </div>
          </div>
          <div>
            <p className={`mb-1.5 ${ui.label}`}>¿Cada cuánto?</p>
            <Select ariaLabel="¿Cada cuánto?" value={String(closure.every)} disabled={readOnly} onChange={(v) => plan({ every: Number(v) })} options={FREQUENCIES.map((f) => ({ value: String(f.every), label: f.label }))} />
          </div>
        </div>
      ) : null}

      {searching ? (
        <p role="status" className="mt-3 flex items-center gap-2 text-[13.5px] text-[#4a5c6d]"><Loader2 size={15} className="animate-spin" aria-hidden /> Buscando horas libres…</p>
      ) : null}
      {error && !searching ? <p role="alert" className="mt-3 text-[13.5px] leading-snug text-[#8a5a0b]">{error}</p> : null}

      {closure.next === "single" && closure.slot && !searching ? (
        <div className="mt-3 rounded-xl bg-accent-mist px-3.5 py-3">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-[#0d1b2a]">
            <CalendarCheck size={17} className="shrink-0 text-accent-deep" aria-hidden />
            {formatLongDay(closure.slot.startAt)}, {formatTime(closure.slot.startAt)}
          </p>
          {readOnly ? null : (
            <button type="button" aria-expanded={picking} onClick={() => { if (!days) void search(closure, fromOf(closure)); setPicking((v) => !v); }} className="mt-1 text-[13px] font-semibold text-accent-deep hover:underline">
              {picking ? "Listo" : "Cambiar la hora"}
            </button>
          )}
          {picking && days ? <OtherHours days={days} chosen={closure.slot.startAt} onPick={(startAt, boxId) => updateClosure({ slot: { startAt, boxId } })} /> : null}
        </div>
      ) : null}

      {isPlan && closure.sessions.length && !searching ? <Dates sessions={closure.sessions} /> : null}

      {closure.next !== "none" && !readOnly ? (
        <div className="mt-2 flex flex-wrap gap-x-1 gap-y-3">
          {isPlan ? (
            <>
              <Optional label="Objetivo" filled={Boolean(closure.objective)} readOnly={readOnly}>
                <label htmlFor="next-objective" className={`mb-1.5 block ${ui.label}`}>Objetivo del plan</label>
                <GrowArea id="next-objective" rows={1} maxLength={200} value={closure.objective} placeholder="Recuperar movilidad del hombro" onChange={(e) => updateClosure({ objective: e.target.value })} />
              </Optional>
              <Optional label="Técnicas" filled={closure.techniques.length > 0} readOnly={readOnly}>
                <p className={`mb-1.5 ${ui.label}`}>Técnicas y equipos</p>
                <div className="flex flex-wrap gap-1.5">
                  {techniques.map((t) => {
                    const on = closure.techniques.includes(t);
                    return <button key={t} type="button" aria-pressed={on} onClick={() => updateClosure({ techniques: on ? closure.techniques.filter((x) => x !== t) : [...closure.techniques, t] })} className={ui.option(on)}>{t}</button>;
                  })}
                </div>
              </Optional>
            </>
          ) : null}
          <Optional label="Nota para ese día" filled={Boolean(closure.notes)} readOnly={readOnly}>
            <label htmlFor="next-notes" className={`mb-1.5 block ${ui.label}`}>Nota para ese día</label>
            <GrowArea id="next-notes" rows={1} maxLength={250} value={closure.notes} placeholder="Traer los exámenes de sangre" onChange={(e) => updateClosure({ notes: e.target.value })} />
          </Optional>
          <Optional label={`Dura ${closure.minutes} minutos`} filled={false} readOnly={readOnly}>
            <p className={`mb-1.5 ${ui.label}`}>¿Cuántos minutos dura?</p>
            <Choices
              label="Cuántos minutos dura"
              options={Array.from(new Set([...MINUTES, closure.minutes])).sort((a, b) => a - b).map((n) => ({ value: n, label: String(n) }))}
              value={closure.minutes}
              disabled={readOnly}
              onPick={(minutes) => change({ minutes }, fromOf(closure))}
            />
          </Optional>
        </div>
      ) : null}
      {closure.next !== "none" && !readOnly && !searching && !error ? <p className="mt-2 text-[12.5px] text-[#4a5c6d]">Se agenda al firmar.</p> : null}
    </section>
  );
}

/** Otra cantidad, escrita a mano. Se busca al terminar de escribir, no con cada número. */
function TotalInput({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState("");
  const send = () => {
    const n = Number(text);
    if (Number.isInteger(n) && n >= 2 && n <= 90 && n !== value) onChange(n);
    else setText("");
  };
  return (
    <input
      aria-label="Otra cantidad de sesiones"
      inputMode="numeric"
      placeholder={TOTALS.includes(value) ? "Otra" : String(value)}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 2))}
      onBlur={send}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-9 w-[68px] rounded-full border border-[#c3ced6] bg-white px-3 text-center text-[13.5px] text-[#0d1b2a] placeholder:text-[#64768a] focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/20"
    />
  );
}

/** Los próximos días con hora, y las horas del día elegido. */
function OtherHours({ days, chosen, onPick }: { days: FreeDay[]; chosen: string; onPick: (startAt: string, boxId: string) => void }) {
  const [date, setDate] = useState(() => days.find((d) => d.slots.some((s) => s.startAt === chosen))?.date ?? days[0]?.date);
  const [all, setAll] = useState(false);
  const day = days.find((d) => d.date === date);
  if (!day) return null;
  // Se parte cerca de la elegida, no a las 8 de la mañana.
  const at = Math.max(0, day.slots.findIndex((s) => s.startAt >= chosen));
  const from = Math.max(0, Math.min(at - HOURS_SHOWN / 2, day.slots.length - HOURS_SHOWN));
  const slots = all ? day.slots : day.slots.slice(from, from + HOURS_SHOWN);
  return (
    <div className="mt-2.5 flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {days.map((d) => <button key={d.date} type="button" aria-pressed={d.date === date} onClick={() => { setDate(d.date); setAll(false); }} className={ui.option(d.date === date)}>{dayName(d.date)}</button>)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {slots.map((s) => <button key={s.startAt} type="button" aria-pressed={s.startAt === chosen} onClick={() => onPick(s.startAt, s.boxId)} className={`${ui.option(s.startAt === chosen)} tabular-nums`}>{s.time}</button>)}
        {!all && day.slots.length > HOURS_SHOWN ? <button type="button" onClick={() => setAll(true)} className="min-h-9 px-2 text-[13px] font-semibold text-accent-deep hover:underline">Más horas</button> : null}
      </div>
    </div>
  );
}

function Dates({ sessions }: { sessions: Closure["sessions"] }) {
  const [all, setAll] = useState(false);
  const shown = all ? sessions : sessions.slice(0, 3);
  return (
    <div className="mt-3 rounded-xl bg-accent-mist px-3.5 py-3 text-[13.5px] text-[#0d1b2a]">
      <p className="flex items-center gap-2 text-[15px] font-semibold"><CalendarCheck size={17} className="shrink-0 text-accent-deep" aria-hidden /> {sessions.length} sesiones</p>
      <ol className="mt-1.5 flex flex-col gap-0.5">
        {shown.map((s) => (
          <li key={s.startAt} className="flex justify-between gap-3 tabular-nums"><span>{formatDay(s.startAt)}</span><span>{formatTime(s.startAt)}</span></li>
        ))}
      </ol>
      {sessions.length > 3 ? <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-[13px] font-semibold text-accent-deep hover:underline">{all ? "Ver menos" : `Ver las ${sessions.length} fechas`}</button> : null}
    </div>
  );
}

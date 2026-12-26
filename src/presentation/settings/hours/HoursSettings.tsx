"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronDown, PartyPopper } from "lucide-react";
import { chileDateString, formatChileTime } from "@/lib/chileTime";
import type { WeekHours } from "@/lib/clinic/hours";
import { useToast } from "@/presentation/common/dialogs";
import { Button, Select, SidePanel, cn } from "@/presentation/ui";
import { SettingCard, SettingPage, SettingWait, ToggleCard, type SaveState } from "../kit";
import CalendarCard, { type DayAction } from "./CalendarCard";
import WeekCard from "./WeekCard";
import { longDay, upcoming, type YearData } from "./calendar";

type Conflict = { id: string; startAt: string; patientName: string; doctorName: string; closedName: string };
type Base = { week: WeekHours; closedOnHolidays: boolean; regionCode: string | null; regions: Array<{ code: string; name: string }>; canEdit: boolean };
type Response = Base & YearData & { ok: boolean; error?: string; year: number; conflicts: Conflict[] };

const URL_BASE = "/api/clinic-settings/holidays";

/** Configuración › Días y horario: cuándo atiende la clínica, sus feriados y los días distintos, en una sola página. */
export default function HoursSettings() {
  const toast = useToast();
  const params = useSearchParams();
  const today = useMemo(() => chileDateString(new Date()), []);
  const [base, setBase] = useState<Base | null>(null);
  const [years, setYears] = useState<Record<number, YearData>>({});
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(params.get("ver") === "citas");
  const timer = useRef<number | null>(null);

  const load = useCallback(async (year: number, quiet = false) => {
    const res = await fetch(`${URL_BASE}?year=${year}`, { cache: "no-store" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as Response | null;
    if (!res?.ok || !json?.ok) {
      if (!quiet) setError(json?.error ?? "No se pudo cargar el horario. Revisa tu conexión e intenta otra vez.");
      return;
    }
    setError(null);
    // La semana en pantalla manda mientras se está editando: aquí solo se refresca el resto.
    setBase((b) => (b ? { ...b, regionCode: json.regionCode, closedOnHolidays: json.closedOnHolidays } : { week: json.week, closedOnHolidays: json.closedOnHolidays, regionCode: json.regionCode, regions: json.regions, canEdit: json.canEdit }));
    setYears((y) => ({ ...y, [json.year]: { holidays: json.holidays, opened: json.opened, closures: json.closures } }));
    setConflicts(json.conflicts);
  }, []);

  const thisYear = Number(today.slice(0, 4));
  useEffect(() => {
    void load(thisYear);
    // El año siguiente también: en diciembre, lo próximo cerrado es el 1 de enero.
    void load(thisYear + 1, true);
  }, [load, thisYear]);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const post = useCallback(
    async (body: unknown): Promise<{ affected: unknown[] } | null> => {
      setState("saving");
      const res = await fetch(URL_BASE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const json = await res?.json().catch(() => null);
      if (!res?.ok || !json?.ok) {
        setState("error");
        toast({ message: json?.error ?? "No se guardó. Revisa tu conexión e intenta otra vez.", tone: "error" });
        return null;
      }
      setState("saved");
      return json;
    },
    [toast],
  );

  function changeWeek(week: WeekHours) {
    const before = base!.week;
    setBase((b) => (b ? { ...b, week } : b));
    // Se espera a que terminen de tocar: marcar tres días es un solo guardado.
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      if (await post({ action: "week", week })) void load(thisYear, true);
      else setBase((b) => (b ? { ...b, week: before } : b));
    }, 700);
  }
  async function set(patch: Partial<Base>, body: unknown) {
    const before = base!;
    setBase({ ...before, ...patch });
    if (!(await post(body))) return setBase(before);
    Object.keys(years).forEach((y) => void load(Number(y), true));
  }
  async function dayAction(a: DayAction) {
    setBusy(true);
    const json = await post(a);
    if (json) {
      const years_ = new Set([Number(a.date.slice(0, 4)), "to" in a && a.to ? Number(a.to.slice(0, 4)) : Number(a.date.slice(0, 4))]);
      await Promise.all(Array.from(years_).map((y) => load(y, true)));
      if (json.affected.length) toast({ message: json.affected.length === 1 ? "Quedó 1 cita en ese cierre." : `Quedaron ${json.affected.length} citas en ese cierre.`, tone: "info", action: { label: "Ver y mover", onClick: () => setListOpen(true) } });
    }
    setBusy(false);
    return Boolean(json);
  }
  const needYear = useCallback((y: number) => void load(y, true), [load]);

  const next = useMemo(() => (base ? upcoming(today, 120, base.week, true, years).find((u) => u.kind === "holiday") : null), [base, today, years]);

  return (
    <SettingPage id="hours" state={state}>
      {!base || !years[thisYear] ? (
        <SettingWait error={error} onRetry={() => void load(thisYear)} />
      ) : (
        <>
          {conflicts.length ? (
            <SettingCard tone="warning" icon={CalendarClock} title={conflicts.length === 1 ? "Hay 1 cita en un día cerrado" : `Hay ${conflicts.length} citas en días cerrados`} hint="Quedaron agendadas antes de cerrar esos días. Muévelas para que nadie llegue y encuentre cerrado." action={<Button onClick={() => setListOpen(true)}>Ver y mover</Button>} />
          ) : null}

          <WeekCard week={base.week} onChange={changeWeek} disabled={!base.canEdit} />
          {base.canEdit ? (
            <p className="px-1 text-[14.5px] text-ink-2">
              ¿Alguien del equipo atiende otros días u horas? Ponlo tocando su nombre en{" "}
              <Link href="/equipo" className="font-semibold text-accent-deep underline-offset-2 hover:underline">
                Personas y permisos
              </Link>
              .
            </p>
          ) : null}

          <ToggleCard
            icon={PartyPopper}
            title="Cerramos los feriados"
            hint="Zensya ya conoce los feriados de Chile, de este año y de los que vienen. Esos días nadie puede tomar hora."
            checked={base.closedOnHolidays}
            disabled={!base.canEdit}
            onChange={(closedOnHolidays) => void set({ closedOnHolidays }, { action: "holidays", closed: closedOnHolidays })}
            off={<p className="text-[14.5px] text-ink-2">Atiendes todos los feriados. Si alguno sí lo cierras, tócalo en el calendario.</p>}
          >
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4 text-[15px] text-ink">
              {next ? (
                <p>
                  El próximo: <b className="font-semibold">{longDay(next.from)}</b>, {next.name}.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2.5">
                <span id="region-label">Región</span>
                <Select value={base.regionCode ?? ""} onChange={(v) => void set({ regionCode: v || null }, { action: "region", regionCode: v || null })} options={base.regions.map((r) => ({ value: r.code, label: r.name }))} placeholder="Elegir" ariaLabel="Región de la clínica" disabled={!base.canEdit} wrapperClassName="w-[240px]" />
                <span className="text-[13px] text-ink-3">Arica y Ñuble tienen un feriado propio.</span>
              </div>
            </div>
          </ToggleCard>

          <CalendarCard today={today} week={base.week} closedOnHolidays={base.closedOnHolidays} years={years} onNeedYear={needYear} onAction={dayAction} busy={busy} canEdit={base.canEdit} />
        </>
      )}
      <ConflictsPanel open={listOpen && conflicts.length > 0} onClose={() => setListOpen(false)} items={conflicts} />
    </SettingPage>
  );
}

/** Las citas por mover, juntas por día. Se abre al costado: la página nunca muestra la lista completa. */
function ConflictsPanel({ open, onClose, items }: { open: boolean; onClose: () => void; items: Conflict[] }) {
  const days = useMemo(() => {
    const map = new Map<string, Conflict[]>();
    for (const c of items) {
      const d = chileDateString(new Date(c.startAt));
      map.set(d, [...(map.get(d) ?? []), c]);
    }
    return Array.from(map.entries());
  }, [items]);
  // Un día abierto a la vez: 40 citas seguidas no las lee nadie.
  const [openDay, setOpenDay] = useState<string | null>(null);
  const current = openDay ?? days[0]?.[0] ?? null;
  return (
    <SidePanel open={open} onClose={onClose} title="Citas en días cerrados" description="Al tocar una, se abre en la agenda para cambiarle la hora.">
      <div className="flex flex-col gap-3">
        {days.map(([date, list]) => {
          const on = date === current;
          return (
            <section key={date} className="rounded-2xl border border-slate-200 bg-slate-50/70">
              <button type="button" aria-expanded={on} onClick={() => setOpenDay(on ? "" : date)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold text-ink first-letter:uppercase">{longDay(date)}</span>
                  <span className="block truncate text-[13.5px] text-ink-2">{list[0].closedName}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-[13.5px] font-medium text-ink-2">
                  {list.length === 1 ? "1 cita" : `${list.length} citas`}
                  <ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} aria-hidden />
                </span>
              </button>
              {on ? (
                <ul className="flex flex-col gap-2 px-3 pb-3">
                  {list.map((c) => (
                    <li key={c.id}>
                      <Link href={`/agenda?cita=${c.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 transition hover:border-accent">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-medium text-ink">{formatChileTime(new Date(c.startAt))} · {c.patientName}</span>
                          <span className="block truncate text-[13.5px] text-ink-2">Con {c.doctorName}</span>
                        </span>
                        <span className="shrink-0 text-[14px] font-semibold text-accent-strong">Mover</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </SidePanel>
  );
}

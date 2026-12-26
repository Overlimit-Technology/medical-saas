"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coffee, X } from "lucide-react";
import { WEEK_ORDER, describeWeek, type DayHours, type WeekHours } from "@/lib/clinic/hours";
import { VISIT_MINUTES, describeOwn, type OwnHours } from "@/lib/clinic/ownHours";
import { useToast } from "@/presentation/common/dialogs";
import { Button } from "@/presentation/ui";
import { WeekFields } from "../hours/WeekCard";
import { Choice, TimeSelect, linkButton, request, withCurrent } from "../kit";

export type ClinicHours = { week: WeekHours; minutes: number };
type Schedule = { weeklyHours: OwnHours | null; visitMinutes: number | null };

const LUNCH: DayHours = { open: "13:00", close: "14:00" };
const minutesLabel = (m: number) => (m === 60 ? "1 hora" : m > 60 ? `1 hora y ${m - 60} min` : `${m} min`);

/**
 * Cuándo atiende una persona y cuánto duran sus citas. Lo usan la reserva por internet, el cambio de hora del paciente,
 * el próximo control y la Agenda.
 */
export default function WorkHours({ id, name, saved, clinic, onSaved }: { id: string; name: string; saved: Schedule; clinic: ClinicHours; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [outside, setOutside] = useState<{ count: number; first: string } | null>(null);
  const before = JSON.stringify(saved);
  useEffect(() => setDraft(JSON.parse(before) as Schedule), [before]);
  const own = draft.weeklyHours;
  const dirty = JSON.stringify(draft) !== before;
  const setOwn = (patch: Partial<OwnHours>) => own && setDraft({ ...draft, weeklyHours: { ...own, ...patch } });

  async function save() {
    setBusy(true);
    const res = await request<{ outside: { count: number; first: string } | null }>(`/api/doctors/${id}`, "PATCH", draft);
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setOutside(res.data.outside);
    toast({ message: `Horario de ${name} guardado.`, tone: "success" });
    await onSaved();
  }

  return (
    <section aria-label={`Cuándo atiende ${name}`} className="flex flex-col gap-4 border-t border-line pt-4">
      <Choice
        label="¿Cuándo atiende?"
        value={own ? "own" : "clinic"}
        onChange={(v) => setDraft({ ...draft, weeklyHours: v === "own" ? { week: clinic.week, pause: null } : null })}
        options={[
          { value: "clinic", label: "Igual que la clínica" },
          { value: "own", label: "Otros días u horas" },
        ]}
      />
      {own ? (
        <>
          <WeekFields week={own.week} onChange={(week) => setOwn({ week })} from="Atiende de" to="a" closed={WEEK_ORDER.filter((d) => !clinic.week[d])} />
          {own.pause ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15.5px] text-ink">
              Descansa de
              <TimeSelect label="Empieza el descanso" value={own.pause.open} onChange={(open) => setOwn({ pause: { open, close: own.pause!.close > open ? own.pause!.close : `${String(Math.min(23, Number(open.slice(0, 2)) + 1)).padStart(2, "0")}:${open.slice(3)}` } })} />
              a
              <TimeSelect label="Termina el descanso" value={own.pause.close} onChange={(close) => (close > own.pause!.open ? setOwn({ pause: { ...own.pause!, close } }) : toast({ message: "El descanso tiene que terminar después de empezar.", tone: "info" }))} />
              <button type="button" onClick={() => setOwn({ pause: null })} className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-ink-2 hover:text-ink">
                <X className="h-4 w-4" aria-hidden /> Sin descanso
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setOwn({ pause: LUNCH })} className="inline-flex h-11 items-center gap-1.5 self-start rounded-full text-[14.5px] font-semibold text-accent-deep hover:underline">
              <Coffee className="h-4 w-4" aria-hidden /> Agregar descanso para almorzar
            </button>
          )}
        </>
      ) : null}
      <Choice
        label="¿Cuánto duran sus citas?"
        value={draft.visitMinutes ?? 0}
        onChange={(m) => setDraft({ ...draft, visitMinutes: m || null })}
        options={[{ value: 0, label: `Lo de la clínica (${minutesLabel(clinic.minutes)})` }, ...withCurrent(VISIT_MINUTES.map((m) => ({ value: m as number, label: minutesLabel(m) })), draft.visitMinutes ?? VISIT_MINUTES[0], minutesLabel)]}
      />
      <p className="rounded-2xl bg-accent-soft px-4 py-3 text-[14.5px] leading-relaxed text-ink" aria-live="polite">
        {name} atiende <b className="font-semibold">{own ? describeOwn(own) : describeWeek(clinic.week)}</b>. La reserva por internet solo ofrece esas horas.
      </p>
      {dirty ? (
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => void save()}>Guardar horario</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setDraft(saved)}>Descartar</Button>
        </div>
      ) : null}
      {outside ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-warning-soft px-4 py-3 text-[14.5px] text-ink">
          {outside.count === 1 ? "Queda 1 cita agendada" : `Quedan ${outside.count} citas agendadas`} fuera de este horario. No se movieron.
          <Link href={`/agenda?cita=${outside.first}`} className={linkButton()}>Ver en la Agenda</Link>
        </p>
      ) : null}
    </section>
  );
}

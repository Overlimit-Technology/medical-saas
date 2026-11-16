"use client";

import { useState } from "react";
import { CalendarCheck2, CalendarClock, DoorOpen, UserX, Wallet } from "lucide-react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import type { ReceptionAppointment } from "@/server/recepcion/RecepcionService";
import { SkeletonRows, StatusPill, btnClass } from "@/presentation/ui/zs";
import { STAGE, WidgetBody, WidgetEmpty, hhmm, useReception } from "./shared";

const mini = "inline-flex h-8 items-center gap-1.5 rounded-full border border-white/80 bg-white/70 px-3 text-[12.5px] font-medium text-slate-700 transition hover:border-[#50c9d5] hover:bg-white disabled:opacity-50";

function Row({ a }: { a: ReceptionAppointment }) {
  const { act, busy, charge, data, now } = useReception();
  const can = data!.can;
  const open = a.stage === "SCHEDULED" || a.stage === "CONFIRMED";
  const started = new Date(a.startAt) <= now;
  const disabled = busy === a.id;
  return (
    <li className="zs-glass-inner rounded-[16px] px-3.5 py-3">
      <div className="flex items-start justify-between gap-2">
        <a href={`/agenda?cita=${a.id}`} className="min-w-0">
          <span className="block font-display text-[15px] font-bold tabular-nums text-slate-900">{hhmm(a.startAt)}</span>
          <span className="block truncate text-[14px] font-medium text-slate-900 hover:underline">{a.patientName}</span>
          <span className="block truncate text-[12px] text-slate-500">{a.boxName}</span>
        </a>
        <StatusPill tone={STAGE[a.stage].tone}>{STAGE[a.stage].label}</StatusPill>
      </div>
      {can.reception || can.charge ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {can.reception && a.stage === "SCHEDULED" ? <button type="button" disabled={disabled} className={mini} onClick={() => void act(a.id, "confirm")}><CalendarCheck2 className="h-3.5 w-3.5" />Confirmar</button> : null}
          {can.reception && open ? <button type="button" disabled={disabled} className={`${mini} !border-[#50c9d5] !bg-[#50c9d5] !text-[#080b04]`} onClick={() => void act(a.id, "arrive")}><DoorOpen className="h-3.5 w-3.5" />Paciente llegó</button> : null}
          {can.reception && open && started ? <button type="button" disabled={disabled} className={mini} onClick={() => void act(a.id, "noshow")}><UserX className="h-3.5 w-3.5" />No vino</button> : null}
          {can.charge && a.paymentStatus === "PENDING" && a.stage !== "CANCELLED" && a.stage !== "NO_SHOW" && (a.arrivedAt || started) ? <button type="button" className={mini} onClick={() => charge(a.id)}><Wallet className="h-3.5 w-3.5" />Cobrar</button> : null}
          {can.reception && open ? <a className={mini} href={`/agenda?cita=${a.id}`}><CalendarClock className="h-3.5 w-3.5" />Reagendar o cancelar</a> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Agenda del día por profesional (columnas o pestañas) con acciones rápidas por cita. */
export default function AgendaWidget({ options }: { options: WidgetOptions["agenda"] }) {
  const { data, status } = useReception();
  const [tab, setTab] = useState<string | null>(null);
  if (status === "loading" || !data) return <SkeletonRows rows={4} />;
  const doctors = data.doctors.filter((d) => !options.doctorIds.length || options.doctorIds.includes(d.id));
  const appts = data.appointments.filter((a) => !(options.hideCancelled && a.stage === "CANCELLED"));
  if (!doctors.length) return <WidgetEmpty title="No hay citas hoy">Cuando se agende alguna, aparece aquí.</WidgetEmpty>;
  const current = doctors.find((d) => d.id === tab) ?? doctors[0];
  const shown = options.view === "tabs" ? [current] : doctors;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {options.view === "tabs" && doctors.length > 1 ? (
        <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-1">
          {doctors.map((d) => (
            <button key={d.id} type="button" onClick={() => setTab(d.id)} className={btnClass(d.id === current.id ? "navy" : "quiet", "sm", "!h-8 !px-3 !text-[13px]")}>{d.name}</button>
          ))}
        </div>
      ) : null}
      <WidgetBody>
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(220px, 1fr))` }}>
          {shown.map((d) => {
            const mine = appts.filter((a) => a.doctorId === d.id);
            return (
              <section key={d.id} className="min-w-0">
                {options.view === "columns" ? (
                  <h3 className="mb-2 flex items-center justify-between gap-2 px-1 text-[13px] font-semibold text-slate-700">
                    <span className="truncate">{d.name}</span>
                    <span className="rounded-full bg-white/80 px-2 text-[11px] text-slate-500">{mine.length}</span>
                  </h3>
                ) : null}
                <ul className="flex flex-col gap-2">{mine.map((a) => <Row key={a.id} a={a} />)}</ul>
              </section>
            );
          })}
        </div>
      </WidgetBody>
    </div>
  );
}

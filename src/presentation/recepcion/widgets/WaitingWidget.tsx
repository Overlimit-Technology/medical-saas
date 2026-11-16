"use client";

import { useEffect, useRef } from "react";
import { BellRing, DoorOpen, LogIn, Undo2 } from "lucide-react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import type { ReceptionAppointment } from "@/server/recepcion/RecepcionService";
import { SkeletonRows, StatusPill } from "@/presentation/ui/zs";
import { STAGE, WidgetBody, WidgetEmpty, hhmm, minutesSince, useReception, waitLabel } from "./shared";

const mini = "inline-flex h-8 items-center gap-1.5 rounded-full border border-white/80 bg-white/70 px-3 text-[12.5px] font-medium text-slate-700 transition hover:border-[#50c9d5] hover:bg-white disabled:opacity-50";
const primary = `${mini} !border-[#50c9d5] !bg-[#50c9d5] !text-[#080b04]`;

/** Un "ding" corto sin archivos de audio. Solo si la persona lo activó en las opciones. */
function ding() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    osc.onended = () => void ctx.close();
  } catch {}
}

function Item({ a, threshold, cards }: { a: ReceptionAppointment; threshold: number; cards: boolean }) {
  const { act, busy, data, now } = useReception();
  const can = data!.can;
  const waited = minutesSince(a.arrivedAt!, now);
  const waiting = a.stage === "WAITING" || a.stage === "CALLED";
  const late = waiting && waited >= threshold;
  const warn = waiting && !late && waited >= Math.ceil(threshold * 0.66);
  const disabled = busy === a.id;
  return (
    <li className={`zs-glass-inner rounded-[16px] px-3.5 py-3 ${late ? "!border-[#e5484d]/50 !bg-[var(--err-bg)]" : warn ? "!border-[#e8a020]/50 !bg-[var(--warn-bg)]" : ""} ${cards ? "flex flex-col gap-2" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <a href={`/agenda?cita=${a.id}`} className="block truncate text-[14.5px] font-semibold text-slate-900 hover:underline">{a.patientName}</a>
          <span className="block truncate text-[12.5px] text-slate-600">{a.doctorName} · {a.boxName}</span>
          <span className="block text-[12px] text-slate-500">Hora {hhmm(a.startAt)} · llegó {hhmm(a.arrivedAt!)}</span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusPill tone={STAGE[a.stage].tone}>{STAGE[a.stage].label}</StatusPill>
          {waiting ? <b className={`font-display text-[15px] font-bold tabular-nums ${late ? "text-[#b91c1c]" : warn ? "text-[#8a5a0b]" : "text-slate-900"}`} aria-label={`Espera ${waitLabel(waited)}`}>{waitLabel(waited)}</b> : null}
        </div>
      </div>
      <div className={`flex flex-wrap gap-1.5 ${cards ? "" : "mt-2"}`}>
        {can.attend && a.stage === "WAITING" ? <button type="button" disabled={disabled} className={primary} onClick={() => void act(a.id, "call")}><BellRing className="h-3.5 w-3.5" />Llamar paciente</button> : null}
        {can.attend && (a.stage === "WAITING" || a.stage === "CALLED") ? <button type="button" disabled={disabled} className={a.stage === "CALLED" ? primary : mini} onClick={() => void act(a.id, "start")}><LogIn className="h-3.5 w-3.5" />En atención</button> : null}
        {can.attend && (a.stage === "CALLED" || a.stage === "IN_ATTENTION") ? <button type="button" disabled={disabled} className={mini} onClick={() => void act(a.id, "back")}><Undo2 className="h-3.5 w-3.5" />Volver a sala</button> : null}
        {can.reception && a.stage === "WAITING" ? <button type="button" disabled={disabled} className={mini} onClick={() => void act(a.id, "unarrive")}><Undo2 className="h-3.5 w-3.5" />Quitar llegada</button> : null}
      </div>
    </li>
  );
}

/** Sala de espera: quién llegó, cuánto lleva, alerta por umbral y respuesta del profesional en vivo. */
export default function WaitingWidget({ options }: { options: WidgetOptions["waiting"] }) {
  const { data, status } = useReception();
  const known = useRef<Set<string> | null>(null);

  const all = (data?.appointments ?? []).filter((a) => a.arrivedAt && (a.stage === "WAITING" || a.stage === "CALLED" || a.stage === "IN_ATTENTION"));
  const list = all
    .filter((a) => !options.doctorId || a.doctorId === options.doctorId)
    .sort((a, b) => (options.sort === "arrival" ? +new Date(a.arrivedAt!) - +new Date(b.arrivedAt!) : +new Date(a.startAt) - +new Date(b.startAt)));

  // Sonido opcional cuando entra alguien nuevo a la sala (o cuando llaman, para recepción).
  const signature = all.map((a) => `${a.id}:${a.stage}`).join("|");
  useEffect(() => {
    if (!data) return;
    const current = new Set(signature ? signature.split("|") : []);
    if (known.current && options.sound) {
      const prev = known.current;
      if (Array.from(current).some((key) => !prev.has(key) && !key.endsWith("IN_ATTENTION"))) ding();
    }
    known.current = current;
  }, [signature, options.sound, data]);

  if (status === "loading" || !data) return <SkeletonRows rows={3} />;
  if (!list.length) {
    return (
      <WidgetEmpty title="Nadie en la sala de espera">
        {data.can.reception ? <>Marca <DoorOpen className="mx-0.5 inline h-3.5 w-3.5" /> “Paciente llegó” en la agenda y aparece aquí.</> : "Cuando recepción marque la llegada de tu paciente, aparece aquí."}
      </WidgetEmpty>
    );
  }
  const cards = options.view === "cards";
  return (
    <WidgetBody>
      <ul className={cards ? "grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]" : "flex flex-col gap-2"}>
        {list.map((a) => <Item key={a.id} a={a} threshold={options.thresholdMinutes} cards={cards} />)}
      </ul>
    </WidgetBody>
  );
}

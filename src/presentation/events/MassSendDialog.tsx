"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2, Mail, Search, Users } from "lucide-react";
import { dayLabel } from "@/lib/events/format";
import Select from "@/presentation/common/Select";
import { cn } from "@/presentation/ui/cn";
import { btnClass, zs } from "@/presentation/ui/zs";
import Modal from "./Modal";
import type { MassStatus, Shareable } from "./types";

type MassTarget =
  | { kind: "event"; item: Pick<Extract<Shareable, { kind: "event" }>["item"], "id" | "title"> }
  | { kind: "promotion"; item: Pick<Extract<Shareable, { kind: "promotion" }>["item"], "id" | "title"> & { highlight?: string | null } };

type Person = { id: string; name: string; email: string; lastVisit: string | null; alreadySent: boolean; reasons?: string[] };
type Progress = { total: number; sent: number; failed: number; pending: number; done: boolean };

const MONTHS = [
  { value: "", label: "Cualquier fecha" },
  { value: "3", label: "Con cita en los últimos 3 meses" },
  { value: "6", label: "Con cita en los últimos 6 meses" },
  { value: "12", label: "Con cita en el último año" },
];

/**
 * Enviar un evento o una promoción por correo a los pacientes que elijas. Solo aparecen quienes
 * aceptaron recibir comunicaciones y tienen correo; cada correo lleva su enlace de baja.
 */
export default function MassSendDialog({
  target,
  initialMessage,
  clinicName,
  status,
  doctors,
  preselect = null,
  onClose,
  onSent,
}: {
  target: MassTarget | null;
  initialMessage: string;
  clinicName: string;
  status: MassStatus;
  doctors: { id: string; name: string }[];
  /** CRM fase 2: destinatarios de una lista de Contactos (se marcan solo esos al abrir). */
  preselect?: { ids: string[]; label: string } | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const [firstDate, setFirstDate] = useState("");
  const [secondDate, setSecondDate] = useState("");
  const [followSubject, setFollowSubject] = useState("");
  const [followMessage, setFollowMessage] = useState("");
  const [scheduleConfirmed, setScheduleConfirmed] = useState(false);
  const [sequence, setSequence] = useState(false);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [months, setMonths] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState(initialMessage);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const firstLoad = useRef(true);

  const targetParam = target ? (target.kind === "event" ? `eventId=${target.item.id}` : `promotionId=${target.item.id}`) : "";

  useEffect(() => {
    if (!target) return;
    setSequence(false);
    setScheduleConfirmed(false);
    setFirstDate("");
    setSecondDate("");
    setFollowSubject("");
    setFollowMessage("");
    setStep(0);
    setPeople(null);
    setSelected(new Set());
    setQ("");
    setDoctorId("");
    setMonths("");
    setError(null);
    setProgress(null);
    setMessage(initialMessage);
    firstLoad.current = true;
    const t = target.item;
    setSubject(
      target.kind === "event"
        ? `${t.title} · ${clinicName}`
        : `${target.item.highlight ? `${target.item.highlight}: ` : ""}${t.title} · ${clinicName}`
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.item.id]);

  // Lista de pacientes según los filtros (la búsqueda espera a que se deje de escribir).
  useEffect(() => {
    if (!target) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(targetParam);
      if (q.trim()) params.set("q", q.trim());
      if (doctorId) params.set("doctorId", doctorId);
      if (months) params.set("months", months);
      fetch(`/api/mass-sends/audience?${params}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (!alive) return;
          if (!j.ok) throw new Error(j.error);
          setPeople(j.items);
          if (firstLoad.current) {
            firstLoad.current = false;
            const wanted = preselect ? new Set(preselect.ids) : null;
            setSelected(new Set((j.items as Person[]).filter((p) => !p.alreadySent && (!wanted || wanted.has(p.id))).slice(0, status.maxRecipients).map((p) => p.id)));
          }
        })
        .catch((e) => alive && setError(e instanceof Error ? e.message : "No se pudo cargar la lista."));
    }, q ? 300 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.item.id, q, doctorId, months]);

  const visible = people ?? [];
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));
  const tooMany = selected.size > status.maxRecipients;
  const sending = step === 2 && progress && !progress.done;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((s) => {
      const next = new Set(s);
      if (allVisibleSelected) visible.forEach((p) => next.delete(p.id));
      else visible.forEach((p) => next.add(p.id));
      return next;
    });

  const send = async () => {
    if (!target) return;
    setError(null);
    if (sequence && (!firstDate || !secondDate || followSubject.trim().length < 3 || followMessage.trim().length < 10)) {
      setError("Completa las fechas y el contenido del segundo correo.");
      return;
    }
    setStep(2);
    setProgress({ total: selected.size, sent: 0, failed: 0, pending: selected.size, done: false });
    try {
      const res = await fetch("/api/mass-sends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(target.kind === "event" ? { eventId: target.item.id } : { promotionId: target.item.id }),
          subject,
          message,
          patientIds: Array.from(selected),
          ...(sequence ? { steps: [
            { subject, message, sendAt: new Date(firstDate).toISOString() },
            { subject: followSubject, message: followMessage, sendAt: new Date(secondDate).toISOString() },
          ] } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo preparar el envío.");
      if (json.sequenceId) {
        setScheduleConfirmed(true);
        setProgress((current) => current ? { ...current, done: true } : current);
        onSent();
        return;
      }
      // Lote a lote hasta terminar: la pantalla avanza el envío mientras está abierta.
      for (let guard = 0; guard < 1000; guard++) {
        const r = await fetch(`/api/mass-sends/${json.id}/process`, { method: "POST" });
        const p = await r.json();
        if (!r.ok || !p.ok) throw new Error(p.error ?? "Se interrumpió el envío.");
        setProgress(p);
        if (p.done) break;
      }
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Se interrumpió el envío.");
      setProgress((p) => (p ? { ...p, done: true } : p));
    }
  };

  const preview = useMemo(() => message.split("\n").slice(0, 6).join("\n"), [message]);

  return (
    <Modal open={Boolean(target)} onClose={() => (sending ? undefined : onClose())} label="Enviar a pacientes" width={600}>
      <div className="border-b border-slate-900/[0.06] px-6 pb-4 pt-6 max-sm:px-5">
        <p className={zs.label}>Envío masivo por correo</p>
        <h2 className="mt-1 font-display text-[20px] font-bold tracking-[-0.4px] text-slate-900">
          {step === 0 ? "¿A quién se lo envías?" : step === 1 ? "Revisa el correo" : scheduleConfirmed ? "Secuencia programada" : progress?.done ? "Envío terminado" : "Enviando…"}
        </h2>
        <p className="mt-1 truncate text-[13px] text-slate-500">«{target?.item.title}»</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 max-sm:px-5">
        {step === 0 ? (
          <>
            <p className="rounded-2xl bg-white/60 px-4 py-3 text-[13px] leading-relaxed text-slate-600">
              Solo aparecen pacientes que <b>aceptaron recibir comunicaciones</b> y tienen correo ({status.patients.emailable} de {status.patients.total}).
              {status.provider === "gmail" ? ` Con el correo actual puedes enviar a ${status.maxRecipients} por vez.` : ""}
            </p>
            {preselect ? (
              <p className="mt-2 rounded-2xl bg-accent-mist/60 px-4 py-2.5 text-[13px] text-slate-700">
                Lista <b>«{preselect.label}»</b>: {preselect.ids.length} {preselect.ids.length === 1 ? "paciente" : "pacientes"}. Quedan marcados los que pueden recibirlo; puedes sumar o quitar a mano.
              </p>
            ) : null}
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr]">
              <label className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, correo o RUT" className={`${zs.input} pl-10`} aria-label="Buscar pacientes" />
              </label>
              {status.seesPatients ? (
                <Select
                  value={doctorId}
                  onChange={setDoctorId}
                  ariaLabel="Atendidos por"
                  options={[{ value: "", label: "Todos los profesionales" }, ...doctors.map((d) => ({ value: d.id, label: `Atendidos por ${d.name}` }))]}
                />
              ) : null}
              <Select value={months} onChange={setMonths} ariaLabel="Última cita" options={MONTHS} searchable={false} />
            </div>

            {!people ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando pacientes…</div>
            ) : visible.length === 0 ? (
              <div className="mt-4 rounded-2xl bg-white/60 px-5 py-8 text-center">
                <Users className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 font-display text-[15px] font-bold text-slate-900">
                  {status.patients.consented === 0 ? "Todavía ningún paciente aceptó recibir comunicaciones" : "Nadie calza con estos filtros"}
                </p>
                <p className="mt-1 text-[13px] text-slate-600">
                  {status.patients.consented === 0
                    ? "Se les pregunta al crear o editar la ficha, al reservar online, al inscribirse a un evento y en el portal."
                    : "Prueba con otros filtros."}
                </p>
              </div>
            ) : (
              <div className="mt-3">
                <label className="flex cursor-pointer items-center gap-2.5 px-1 py-1.5 text-[13px] font-semibold text-slate-700">
                  <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} className="h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
                  Seleccionar {visible.length === 1 ? "a la persona de la lista" : `a las ${visible.length} personas de la lista`}
                </label>
                <ul className="mt-1 max-h-[300px] space-y-1 overflow-y-auto pr-1">
                  {visible.map((p) => (
                    <li key={p.id}>
                      <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition", selected.has(p.id) ? "bg-accent-mist" : "bg-white/60 hover:bg-white/85")}>
                        <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 shrink-0 accent-[rgb(var(--rd-accent-strong))]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-slate-900">{p.name}</span>
                          <span className="block truncate text-[12px] text-slate-500">
                            {p.email}
                            {p.lastVisit ? ` · última cita ${dayLabel(new Date(p.lastVisit))}` : " · sin citas"}
                          </span>
                        </span>
                        {p.reasons?.[0] ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong" title={p.reasons.join(" · ")}>{p.reasons[0]}</span> : null}
                        {p.alreadySent ? <span className="shrink-0 rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-600">Ya lo recibió</span> : null}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div>
              <label htmlFor="mass-subject" className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-600">Asunto</label>
              <input id="mass-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} className={zs.input} />
            </div>
            <div>
              <label htmlFor="mass-message" className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-600">Mensaje</label>
              <textarea id="mass-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={8} maxLength={4000} className={`${zs.input} resize-y text-[14px] leading-relaxed`} />
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={sequence} onChange={(event) => setSequence(event.target.checked)} />
              Programar una secuencia de dos correos
            </label>
            {sequence && (
              <fieldset className="grid gap-3 rounded-2xl border p-4 text-sm">
                <label>Fecha del primer correo
                  <DateField withTime value={firstDate} onChange={setFirstDate} allowClear={false} />
                </label>
                <label>Fecha del segundo correo
                  <DateField withTime value={secondDate} onChange={setSecondDate} allowClear={false} />
                </label>
                <label>Asunto del segundo correo
                  <input className={zs.input} maxLength={150} value={followSubject} onChange={(event) => setFollowSubject(event.target.value)} />
                </label>
                <label>Segundo correo
                  <textarea className={zs.input} maxLength={4000} value={followMessage} onChange={(event) => setFollowMessage(event.target.value)} />
                </label>
              </fieldset>
            )}
            <div className="rounded-2xl border border-white/80 bg-white/70 p-4">
              <p className={zs.label}>Así lo verán</p>
              <p className="mt-2 text-[13.5px] text-slate-700">Hola {visible.find((p) => selected.has(p.id))?.name.split(" ")[0] ?? "Camila"},</p>
              <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed text-slate-700">{preview}{message.split("\n").length > 6 ? "\n…" : ""}</p>
              <span className="mt-3 inline-flex rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent">
                {target?.kind === "event" ? "Ver el evento e inscribirme" : "Ver la promoción"}
              </span>
              <p className="mt-3 text-[11.5px] text-slate-500">Al pie: «Recibes este correo porque aceptaste recibir novedades de {clinicName}. Dejar de recibir estos correos».</p>
            </div>
          </div>
        ) : null}

        {scheduleConfirmed && <p className="py-4 text-center" role="status">Los dos correos quedaron programados.</p>}
        {step === 2 && progress && !scheduleConfirmed ? (
          <div className="py-4">
            {progress.done && !error ? <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" /> : null}
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-900/[0.08]">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${progress.total ? Math.round(((progress.sent + progress.failed) / progress.total) * 100) : 0}%` }}
              />
            </div>
            <p className="mt-3 text-center text-[14px] text-slate-700">
              {progress.sent} de {progress.total} enviados
              {progress.failed ? ` · ${progress.failed} no se pudieron enviar` : ""}
            </p>
            {!progress.done ? <p className="mt-1 text-center text-[12.5px] text-slate-500">No cierres esta ventana hasta que termine.</p> : null}
          </div>
        ) : null}

        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700" role="alert">{error}</p> : null}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-900/[0.06] px-6 py-4 max-sm:px-5">
        {step === 1 ? (
          <button type="button" onClick={() => setStep(0)} className="rounded-full px-2 py-1 text-[14px] font-medium text-slate-600 hover:text-slate-900">Atrás</button>
        ) : null}
        {step === 0 ? (
          <span className={cn("text-[13px]", tooMany ? "font-semibold text-rose-700" : "text-slate-500")}>
            {selected.size} {selected.size === 1 ? "seleccionado" : "seleccionados"}
            {tooMany ? ` · máximo ${status.maxRecipients}` : ""}
          </span>
        ) : null}
        <div className="ml-auto flex gap-2">
          {step < 2 ? (
            <button type="button" onClick={onClose} className={btnClass("quiet", "sm")}>Cancelar</button>
          ) : null}
          {step === 0 ? (
            <button type="button" onClick={() => setStep(1)} disabled={selected.size === 0 || tooMany} className={btnClass("primary", "sm")}>Siguiente</button>
          ) : null}
          {step === 1 ? (
            <button type="button" onClick={() => void send()} disabled={subject.trim().length < 3 || message.trim().length < 10} className={btnClass("primary", "sm")}>
              <Mail className="h-4 w-4" /> {sequence ? "Programar para" : "Enviar a"} {selected.size} {selected.size === 1 ? "paciente" : "pacientes"}
            </button>
          ) : null}
          {step === 2 && progress?.done ? (
            <button type="button" onClick={onClose} className={btnClass("primary", "sm")}>Listo</button>
          ) : null}
          {sending ? <span className="inline-flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Enviando…</span> : null}
        </div>
      </div>
    </Modal>
  );
}

"use client";

import { visitNote, visitReason } from "@/lib/agenda/visitNote";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { videoAppName } from "@/lib/agenda/videoCall";
import { ArrowLeft, Loader2, Play } from "lucide-react";
import AppointmentConsents from "@/presentation/consents/AppointmentConsents";
import { reservedText } from "@/lib/clinical/careReasons";
import { ATTENTION_CONSENT_TEXT } from "@/lib/clinical/consentText";
import { useConfirm } from "@/presentation/ui";
import { btnClass } from "@/presentation/ui/zs";
import type { ConsultationState, VisitProps } from "../ConsultationViewModel";
import { formatDate, formatRelative, formatTime } from "../consultation.utils";
import { ui } from "../consultation.ui";
import AttentionTypePicker, { type PickerType } from "./AttentionTypePicker";
import { AllergyChip, aboutPatient, initialsOf } from "./VisitHeader";

type Props = { state: ConsultationState & { bootstrap: VisitProps["state"]["bootstrap"] }; actions: VisitProps["actions"]; /** Viene de tocar «Atender» en otra pantalla. */ direct: boolean };

/** Quién viene y por qué, con un solo botón: «Atender». */
export default function StartGate({ state, actions, direct }: Props) {
  const { bootstrap, canWrite, busy, actionError, role } = state;
  const { patient, appointment, history, attention, consent } = bootstrap;
  const confirm = useConfirm();
  const [types, setTypes] = useState<PickerType[]>(attention.types);
  const [typeKey, setTypeKey] = useState<string | null>(attention.suggestedKey);
  const [choosing, setChoosing] = useState(!attention.suggestedKey);
  const minor = patient.age !== null && patient.age < 18;
  // Si es menor de edad acepta quien la acompaña: su nombre se escribe siempre.
  const [another, setAnother] = useState(minor);
  const [signer, setSigner] = useState("");
  const [reading, setReading] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const onConsents = useCallback((list: string[]) => setMissing(list), []);

  const cancelled = appointment.status === "CANCELLED";
  const finished = appointment.status === "COMPLETED" || appointment.status === "NO_SHOW";
  const type = types.find((t) => t.key === typeKey) ?? null;
  const signerName = another ? signer.trim() : patient.fullName;
  const can = canWrite && !cancelled && Boolean(type) && !missing.length && (Boolean(consent) || signerName.length >= 2);
  const last = history.timeline.find((v) => !v.reserved) ?? history.timeline[0];
  const reason = visitReason(appointment.notes);
  const origin = reason ? null : visitNote(appointment.notes);

  // Ya se tocó «Atender»: con todo listo no se pregunta de nuevo. La aceptación de la persona nunca se da por hecha.
  const tried = useRef(false);
  const auto = direct && canWrite && !cancelled && !finished && Boolean(consent) && Boolean(attention.suggestedKey);
  const { start } = actions;
  useEffect(() => {
    if (!auto || tried.current) return;
    tried.current = true;
    void start(attention.suggestedKey!, null);
  }, [auto, attention.suggestedKey, start]);

  if (busy === "start" || (auto && !actionError)) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-24 text-[15px] text-[#4a5c6d]">
        <Loader2 size={18} className="animate-spin" aria-hidden /> Abriendo la atención de {patient.firstName}…
      </p>
    );
  }

  const noShow = async () => {
    if (await confirm({ title: `¿${patient.firstName} no vino?`, message: "La cita queda como «No vino».", confirmLabel: "No vino" })) await actions.noShow();
  };

  return (
    <div className="mx-auto w-full max-w-2xl py-2">
      <Link href="/agenda" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-[14px] font-medium text-[#4a5c6d] hover:text-[#0d1b2a]"><ArrowLeft size={16} aria-hidden /> Volver a la agenda</Link>
      <div className={ui.card}>
        <div className="flex items-center gap-3.5">
          <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-accent font-display text-[16px] font-bold text-on-accent">{initialsOf(patient)}</span>
          <div className="min-w-0">
            <h1 className="font-display text-[22px] font-bold leading-tight tracking-[-0.5px] text-[#0d1b2a]">{patient.fullName}</h1>
            <p className="text-[14px] tabular-nums text-[#4a5c6d]">{aboutPatient(patient)}</p>
          </div>
        </div>
        <p className="mt-4 text-[14.5px] text-[#0d1b2a]">
          {formatDate(appointment.startAt)}, {formatTime(appointment.startAt)} en {appointment.boxName}
          {appointment.arrivedAt ? <span className="text-accent-deep">. Llegó a las {formatTime(appointment.arrivedAt)}</span> : appointment.delayMinutes ? <span className="text-[#8a5a0b]">. Avisó que llega {appointment.delayMinutes} minutos tarde</span> : null}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5"><AllergyChip allergies={bootstrap.allergies} /></div>
        <dl className="mt-4 flex flex-col gap-2.5 text-[14.5px] leading-snug text-[#0d1b2a]">
          {appointment.videoLink && !cancelled ? <div><dt className="text-[13px] text-[#4a5c6d]">Es por videollamada</dt><dd><a href={appointment.videoLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-deep hover:underline">Entrar a {videoAppName(appointment.videoLink)}</a></dd></div> : null}
          {appointment.service ? <div><dt className="text-[13px] text-[#4a5c6d]">Viene a</dt><dd>{appointment.service}</dd></div> : null}
          {reason ? <div><dt className="text-[13px] text-[#4a5c6d]">Motivo al agendar</dt><dd className="whitespace-pre-line">{reason}</dd></div> : null}
          {origin ? <div><dt className="text-[13px] text-[#4a5c6d]">Cómo se agendó</dt><dd>{origin}</dd></div> : null}
          <div>
            <dt className="text-[13px] text-[#4a5c6d]">{last ? `Última atención, ${formatRelative(last.startedAt)}` : "Historial"}</dt>
            <dd>{!last ? "Es su primera atención en la clínica." : last.reserved ? reservedText(last.reserved) : last.diagnosis ?? last.chiefComplaint ?? "Sin diagnóstico anotado."}</dd>
          </div>
        </dl>

        {actionError ? <p role="alert" className="mt-4 rounded-xl border border-[#e5484d]/40 bg-[#fde4e4] px-3.5 py-3 text-[14px] text-[#0d1b2a]">{actionError}</p> : null}

        {cancelled ? (
          <p className="mt-5 rounded-xl bg-[#fde4e4] px-3.5 py-3 text-[14px] text-[#0d1b2a]">Esta cita está cancelada. Agéndala de nuevo para poder atender.</p>
        ) : !canWrite ? (
          <p className="mt-5 rounded-xl bg-[#fcefd6] px-3.5 py-3 text-[14px] text-[#0d1b2a]">Todavía no empieza. Solo {appointment.doctorName} puede atender esta cita.</p>
        ) : (
          <div className="mt-5 flex flex-col gap-4 border-t border-[#e8edf1] pt-5">
            {finished ? <p className="rounded-xl bg-[#fcefd6] px-3.5 py-3 text-[14px] text-[#0d1b2a]">Esta cita ya está cerrada. Si sigues, se abre otra atención sobre la misma cita.</p> : null}
            {choosing ? (
              <AttentionTypePicker
                types={types}
                selectedKey={typeKey}
                suggestedKey={attention.suggestedKey}
                preselectedKey={attention.preselectedKey}
                canManage={canWrite}
                canShare={role === "ADMIN"}
                onSelect={setTypeKey}
                onTypesChange={setTypes}
              />
            ) : (
              <p className="text-[14.5px] text-[#0d1b2a]">
                <span className="block text-[13px] text-[#4a5c6d]">Tipo de atención</span>
                <b className="font-semibold">{type?.name}</b>
                <button type="button" onClick={() => setChoosing(true)} className="ml-2 min-h-8 font-semibold text-accent-deep hover:underline">Cambiar</button>
              </p>
            )}

            <AppointmentConsents appointmentId={appointment.id} patientId={patient.id} attentionTypeKey={typeKey} canAct={canWrite} onChange={onConsents} />
            {missing.length ? <p role="status" className="text-[13.5px] text-[#8a5a0b]">Falta firmar: {missing.join(", ")}.</p> : null}

            {!consent ? (
              <div className="rounded-xl bg-[#f4f7f9] px-3.5 py-3 text-[14px] leading-snug text-[#0d1b2a]">
                <p>
                  {minor ? `${patient.firstName} es menor de edad: acepta la atención quien la acompaña.` : `Al tocar «Atender» confirmas que ${another ? "esta persona" : patient.firstName} aceptó la atención.`}{" "}
                  <button type="button" aria-expanded={reading} onClick={() => setReading((v) => !v)} className="font-semibold text-accent-deep hover:underline">{reading ? "Ocultar" : "Ver qué acepta"}</button>
                  {!another ? <> · <button type="button" onClick={() => setAnother(true)} className="font-semibold text-accent-deep hover:underline">Acepta otra persona</button></> : null}
                </p>
                {reading ? <p className="mt-2 text-[13.5px] text-[#34465a]">{ATTENTION_CONSENT_TEXT}</p> : null}
                {another ? (
                  <label className="mt-3 block">
                    <span className={`mb-1.5 block ${ui.label}`}>Nombre de quien acepta</span>
                    <input value={signer} maxLength={120} onChange={(e) => setSigner(e.target.value)} className={ui.input} placeholder={minor ? "Madre, padre o tutor" : "Nombre y apellido"} />
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={!can || busy !== null} onClick={() => type && void start(type.key, consent ? null : signerName)} className={btnClass("primary", "md", "flex-1 justify-center")}>
                <Play size={17} aria-hidden /> Atender
              </button>
              {finished ? null : <button type="button" disabled={busy !== null} onClick={() => void noShow()} className={btnClass("quiet", "md")}>No vino</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

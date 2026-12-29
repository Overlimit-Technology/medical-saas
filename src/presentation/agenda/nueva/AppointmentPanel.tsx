"use client";

import { visitNote } from "@/lib/agenda/visitNote";
import { useEffect, useState } from "react";
import { BellRing, CalendarCheck2, CalendarX2, Clock3, Copy, CreditCard, DoorOpen, FileText, MessageCircleHeart, MoveRight, Stethoscope, UserX, Video } from "lucide-react";
import { Avatar, Badge, Button, Chip, Field, SidePanel, SuccessCheck, Textarea, useToast } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { videoAppName } from "@/lib/agenda/videoCall";
import { chileMinutes, hhmm, labelDay, dateOf } from "./time";
import AppointmentConsents from "@/presentation/consents/AppointmentConsents";
import AppointmentRecords from "@/presentation/clinical-records/AppointmentRecords";
import CareGate from "@/presentation/clinical/CareGate";
import { doctorName, patientName, visibleState, type AgendaAppointment, type AgendaContext } from "./types";

type Mode = "acciones" | "cancelar" | "fichas";

const CANCEL_REASONS = ["Lo pidió el paciente", "No pudo venir", "Lo decidió la clínica", "Error al agendar"];

/**
 * Panel de una cita: todas las acciones en un solo lugar y sin salir de la Agenda.
 * Cancelar pide el motivo y deja "Deshacer" en el aviso.
 */
export default function AppointmentPanel({
  appointment,
  ctx,
  now,
  onClose,
  onChanged,
  onCharge,
  onEdit,
  initialMode = "acciones",
}: {
  /** 1.5: con `?cita=<id>&ver=fichas` el panel abre directo en las fichas de la cita. */
  initialMode?: Mode;
  appointment: AgendaAppointment | null;
  ctx: AgendaContext;
  now: Date;
  onClose: () => void;
  onChanged: () => void;
  onCharge: (id: string) => void;
  onEdit: (a: AgendaAppointment) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("acciones");
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 3.3: abono pagado en línea de esta cita (se pregunta si devolverlo al cancelar).
  const [deposit, setDeposit] = useState<{ paymentId: string; refundable: number; canRefund: boolean } | null>(null);
  const [refundDeposit, setRefundDeposit] = useState(true);
  useEffect(() => {
    const apptId = appointment?.id;
    if (mode !== "cancelar" || !apptId) return;
    let alive = true;
    fetch(`/api/payments/appointment/${encodeURIComponent(apptId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok: boolean; deposit: { paymentId: string; refundable: number } | null; canRefund: boolean }) => {
        if (alive) setDeposit(j.ok && j.deposit ? { ...j.deposit, canRefund: j.canRefund } : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mode, appointment?.id]);
  const [celebrate, setCelebrate] = useState(false);
  const [surveyUrl, setSurveyUrl] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode === "fichas" && ctx.can.clinical ? "fichas" : "acciones");
    setReason(CANCEL_REASONS[0]);
    setDetail("");
    setError(null);
    setCelebrate(false);
    setSurveyUrl(null);
  }, [appointment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!appointment) return <SidePanel open={false} onClose={onClose} title="">{null}</SidePanel>;
  const a = appointment;
  const st = visibleState(a, now);
  const active = a.status === "SCHEDULED" || a.status === "CONFIRMED";
  const isToday = dateOf(a.startAt) === new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(now);
  const canEdit = ctx.can.edit;

  const call = async (key: string, input: RequestInfo, init: RequestInit, okMsg?: string, undo?: () => Promise<Response>) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(input, { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) throw new Error(json?.error ?? "No se pudo guardar. Intenta de nuevo.");
      onChanged();
      refreshShell();
      if (okMsg)
        toast({
          tone: "success",
          message: okMsg,
          action: undo
            ? {
                label: "Deshacer",
                onClick: async () => {
                  await undo();
                  onChanged();
                  refreshShell();
                },
              }
            : undefined,
        });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const patch = (body: Record<string, unknown>) => ({ method: "PATCH", body: JSON.stringify(body) });
  const url = `/api/appointments/${a.id}`;
  const arrival = (body: Record<string, unknown>) => ({ method: "POST", body: JSON.stringify(body) });

  const confirm = async () => {
    const ok = await call("confirm", url, patch({ status: "CONFIRMED" }), `Cita de ${patientName(a)} confirmada.`, () => fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "SCHEDULED" }) }));
    if (ok) setCelebrate(true);
  };

  const cancel = async () => {
    const previous = a.status;
    const ok = await call(
      "cancel",
      url,
      { method: "DELETE", body: JSON.stringify({ reason: detail.trim() ? `${reason}: ${detail.trim()}` : reason, cancelledBy: reason === "Lo pidió el paciente" || reason === "No pudo venir" ? "PATIENT" : "STAFF" }) },
      `Cita de ${patientName(a)} cancelada. La hora quedó libre.`,
      () => fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: previous }) }),
    );
    if (!ok) return;
    if (deposit?.canRefund && refundDeposit) {
      setBusy("cancel");
      const res = await fetch(`/api/payments/${encodeURIComponent(deposit.paymentId)}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: null, reason: "Cita cancelada por la clínica" }),
      }).catch(() => null);
      const json = res ? await res.json().catch(() => null) : null;
      setBusy(null);
      if (!json?.ok) {
        setError(`La cita quedó cancelada, pero el abono no se pudo devolver: ${json?.error ?? "sin conexión"}. Puedes hacerlo desde Caja › Administrar › Pagos por internet.`);
        return;
      }
    }
    onClose();
  };

  // Encuesta de satisfacción: enlace personal para mandarlo a mano (el envío automático sale por WhatsApp o correo).
  const surveyMessage = (link: string) => `Hola ${a.patient.firstName}, gracias por atenderte con nosotros. ¿Nos cuentas cómo te fue? Son dos preguntas: ${link}`;
  const waPhone = (() => {
    const digits = (a.patient.phone ?? "").replace(/[^0-9]/g, "");
    if (!digits) return "";
    return digits.length === 9 ? `56${digits}` : digits;
  })();
  const createSurvey = async () => {
    setBusy("survey");
    setError(null);
    try {
      const res = await fetch(`${url}/survey-link`, { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo crear el enlace de la encuesta.");
      setSurveyUrl(json.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear el enlace de la encuesta.");
    } finally {
      setBusy(null);
    }
  };
  const copyVideo = async () => {
    if (!a.videoLink) return;
    try {
      await navigator.clipboard.writeText(`Hola ${a.patient.firstName}, tu cita del ${labelDay(dateOf(a.startAt)).toLowerCase()} a las ${hhmm(chileMinutes(a.startAt))} es por videollamada. Entra aquí: ${a.videoLink}`);
      toast({ tone: "success", message: "Mensaje con el enlace copiado." });
    } catch {
      toast({ tone: "error", message: "No se pudo copiar el enlace." });
    }
  };
  const copySurvey = async () => {
    if (!surveyUrl) return;
    try {
      await navigator.clipboard.writeText(surveyMessage(surveyUrl));
      toast({ tone: "success", message: "Mensaje con la encuesta copiado." });
    } catch {
      toast({ tone: "error", message: "No se pudo copiar. Selecciona el enlace y cópialo a mano." });
    }
  };

  const start = chileMinutes(a.startAt);
  const end = chileMinutes(a.endAt);

  return (
    <SidePanel
      open
      onClose={onClose}
      title={patientName(a)}
      description={`${labelDay(dateOf(a.startAt))} · ${hhmm(start)} a ${hhmm(end)}`}
      footer={
        mode === "cancelar" ? (
          <>
            <Button variant="ghost" onClick={() => setMode("acciones")}>Volver</Button>
            <Button variant="danger" icon={CalendarX2} loading={busy === "cancel"} onClick={cancel}>Cancelar la cita</Button>
          </>
        ) : undefined
      }
    >
      {mode === "fichas" && ctx.can.clinical ? (
        <div className="flex flex-col gap-4">
          <button type="button" onClick={() => setMode("acciones")} className="self-start text-sm font-medium text-accent-strong hover:underline">Volver a la cita</button>
          <CareGate patientId={a.patientId} name={patientName(a)}>
            <AppointmentRecords appointmentId={a.id} patientId={a.patientId} patientName={patientName(a)} doctorName={doctorName(a)} />
          </CareGate>
        </div>
      ) : mode === "cancelar" ? (
        <div className="flex flex-col gap-5">
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">
            La hora de las {hhmm(start)} queda libre para otro paciente. Podrás deshacerlo desde el aviso.
          </p>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">¿Por qué se cancela?</legend>
            <div className="flex flex-wrap gap-2">
              {CANCEL_REASONS.map((r) => <Chip key={r} label={r} selected={reason === r} onClick={() => setReason(r)} />)}
            </div>
          </fieldset>
          <Field label="Detalle" optional>
            <Textarea rows={2} maxLength={200} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Ej: reagendará la próxima semana" />
          </Field>
          {deposit ? (
            deposit.canRefund ? (
              <label className="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink">
                <input type="checkbox" className="mt-0.5" checked={refundDeposit} onChange={(e) => setRefundDeposit(e.target.checked)} />
                <span>
                  ¿Devolver el abono? El paciente pagó <b>${deposit.refundable.toLocaleString("es-CL")}</b> en línea. Se devuelve por el mismo medio de pago.
                </span>
              </label>
            ) : (
              <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
                Esta cita tiene un abono pagado en línea de ${deposit.refundable.toLocaleString("es-CL")}. Pide a Administración que lo devuelva desde Caja › Administrar › Pagos por internet.
              </p>
            )
          ) : null}
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <Avatar name={patientName(a)} size={48} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink">{patientName(a)}</p>
              <p className="truncate text-sm text-ink-2">{[a.patient.run, a.patient.phone].filter(Boolean).join(" · ") || "Sin teléfono registrado"}</p>
            </div>
            {a.isOverbook ? <Badge tone="warning">Sobrecupo</Badge> : null}
            {celebrate ? <SuccessCheck play size={40} /> : <Badge tone={st.tone} dot>{st.label}</Badge>}
          </div>

          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Profesional</dt><dd className="font-medium">{doctorName(a)}</dd></div>
            <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Box</dt><dd className="font-medium">{a.box.name}</dd></div>
            <div className="rounded-xl bg-surface-2 p-3">
              <dt className="text-ink-3">Pago</dt>
              <dd className="font-medium">{a.paymentStatus === "PAID" ? "Cobrada" : a.paymentStatus === "WAIVED" ? "Exenta" : "Pendiente"}</dd>
            </div>
            <div className="rounded-xl bg-surface-2 p-3">
              <dt className="text-ink-3">Viene a</dt>
              <dd className="font-medium">
                {a.treatment?.name ?? a.treatmentPlan?.name ?? "Sin definir"}
                {a.treatmentPlan ? <span className="block text-[13px] font-normal text-ink-2">Sesión {a.treatmentPlan.sessionIndex ?? "?"} de {a.treatmentPlan.totalSessions}</span> : null}
              </dd>
            </div>
          </dl>
          {a.videoLink ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-accent-soft px-3 py-2.5 text-sm text-ink">
              <Video className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
              <span className="min-w-0 flex-1 font-medium">Por videollamada <span className="font-normal text-ink-2">({videoAppName(a.videoLink)})</span></span>
              {active ? (
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={Copy} onClick={copyVideo}>Copiar mensaje</Button>
                  <Button size="sm" onClick={() => window.open(a.videoLink!, "_blank", "noopener,noreferrer")}>Entrar</Button>
                </span>
              ) : null}
            </div>
          ) : null}
          {a.resources && a.resources.length ? (
            <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm"><span className="text-ink-3">Salas y equipos: </span><span className="font-medium">{a.resources.map((r) => r.name).join(", ")}</span></p>
          ) : null}
          {visitNote(a.notes) ? <p className="rounded-xl border border-line px-3 py-2 text-sm text-ink-2">{visitNote(a.notes)}</p> : null}
          {active ? <AppointmentConsents appointmentId={a.id} patientId={a.patientId} canAct={canEdit} /> : null}

          <div className="flex flex-col gap-2">
            {/* QA sesión 10: si ya llegó, confirmar no tiene sentido. */}
            {canEdit && a.status === "SCHEDULED" && !a.arrivedAt ? (
              <Button icon={CalendarCheck2} loading={busy === "confirm"} onClick={confirm} fullWidth>Confirmar cita</Button>
            ) : null}
            {canEdit && active && isToday && !a.arrivedAt ? (
              <Button
                variant={a.status === "CONFIRMED" ? "primary" : "secondary"}
                icon={DoorOpen}
                loading={busy === "arrived"}
                fullWidth
                onClick={() => call("arrived", `${url}/arrival`, arrival({ status: "ARRIVED", notify: true }), `${patientName(a)} llegó. Se avisó a ${doctorName(a)}.`, () => fetch(`${url}/arrival`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "WAITING" }) }))}
              >
                Llegó
              </Button>
            ) : null}
            {canEdit && active && isToday && !a.arrivedAt ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2">
                <Clock3 className="h-4 w-4 text-ink-3" aria-hidden />
                <span className="text-sm text-ink-2">Avisó que llega tarde:</span>
                {[10, 15, 30].map((m) => (
                  <Chip key={m} label={`${m} min`} selected={a.delayMinutes === m} onClick={() => void call(`delay${m}`, `${url}/arrival`, arrival({ status: "DELAYED", delayMinutes: m, notify: true }), `Se avisó a ${doctorName(a)} que ${patientName(a)} llega ${m} min tarde.`)} />
                ))}
              </div>
            ) : null}
            {canEdit && a.arrivedAt && active ? (
              <Button variant="secondary" icon={BellRing} loading={busy === "notify"} fullWidth onClick={() => call("notify", `${url}/arrival`, arrival({ status: "ARRIVED", notify: true }), `Se volvió a avisar a ${doctorName(a)}.`)}>
                Avisar otra vez al profesional
              </Button>
            ) : null}
            {ctx.can.attend && active ? (
              // Quien atiende entra directo a escribir; administración mira.
              <Button icon={Stethoscope} fullWidth onClick={() => window.location.assign(`/atenciones/${a.id}${ctx.me.role === "DOCTOR" && a.doctorId === ctx.me.id ? "?atender=1" : ""}`)}>Atender</Button>
            ) : null}
            {ctx.can.caja && a.status !== "CANCELLED" && a.paymentStatus === "PENDING" ? (
              <Button variant="soft" icon={CreditCard} fullWidth onClick={() => onCharge(a.id)}>Cobrar</Button>
            ) : null}
            {/* PA17: una cita de sesión grupal se mueve desde el panel de la sesión. */}
            {canEdit && active && !a.groupSessionId ? (
              <Button variant="secondary" icon={MoveRight} fullWidth onClick={() => onEdit(a)}>Reprogramar</Button>
            ) : null}
            {canEdit && a.status === "COMPLETED" ? (
              surveyUrl ? (
                <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <p className="text-sm text-ink-2">Enlace de la encuesta (sirve 14 días, se responde una vez):</p>
                  <p className="break-all rounded-lg bg-surface-2 px-2 py-1.5 font-mono text-xs text-ink">{surveyUrl}</p>
                  <div className="flex flex-wrap gap-2">
                    {waPhone ? (
                      <Button size="sm" icon={MessageCircleHeart} onClick={() => window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(surveyMessage(surveyUrl))}`, "_blank", "noopener,noreferrer")}>
                        Enviar por WhatsApp
                      </Button>
                    ) : null}
                    <Button size="sm" variant="secondary" icon={Copy} onClick={copySurvey}>Copiar mensaje</Button>
                  </div>
                </div>
              ) : (
                <Button variant="soft" icon={MessageCircleHeart} loading={busy === "survey"} fullWidth onClick={createSurvey}>Pedir su opinión</Button>
              )
            ) : null}
            {ctx.can.clinical && a.status === "COMPLETED" ? (
              <Button icon={Stethoscope} fullWidth onClick={() => window.location.assign(`/atenciones/firmada/${a.id}`)}>Ver la atención</Button>
            ) : null}
            {ctx.can.clinical ? (
              <Button variant="ghost" icon={FileText} fullWidth onClick={() => setMode("fichas")}>Fichas de esta cita</Button>
            ) : null}
            {canEdit && active && new Date(a.startAt) <= now ? (
              <Button variant="ghost" icon={UserX} loading={busy === "noshow"} fullWidth onClick={() => call("noshow", url, patch({ status: "NO_SHOW" }), `${patientName(a)} quedó como "No vino".`, () => fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: a.status }) }))}>
                No vino
              </Button>
            ) : null}
            {canEdit && active ? (
              <Button variant="ghost" icon={CalendarX2} fullWidth className="text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setMode("cancelar")}>Cancelar cita…</Button>
            ) : null}
          </div>
          {a.paymentStatus === "PAID" ? <p className="text-center text-xs text-ink-3">Ya está cobrada.</p> : null}
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          {!canEdit && !ctx.can.attend ? <p className="text-sm text-ink-3">Solo puedes ver esta cita.</p> : null}
        </div>
      )}
    </SidePanel>
  );
}

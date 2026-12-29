"use client";

import { useState } from "react";
import { CalendarClock, CalendarCheck2, CalendarX2, Loader2, Phone, Video } from "lucide-react";
import type { PublicAppointment } from "@/server/appointments/AppointmentActions";
import RescheduleSlotPicker from "@/presentation/common/RescheduleSlotPicker";

const TZ = "America/Santiago";
const dayLabel = (iso: string) => {
  const s = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const timeLabel = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

const STATUS: Record<string, string> = {
  SCHEDULED: "Por confirmar",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
  COMPLETED: "Atendida",
  NO_SHOW: "No asististe",
};

export default function AppointmentActionsPanel({
  token,
  clinic,
  patientFirstName,
  initial,
}: {
  token: string;
  clinic: { name: string; phone: string | null; address: string | null };
  patientFirstName: string;
  initial: PublicAppointment[];
}) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const act = async (id: string, action: "confirm" | "cancel") => {
    setBusy(`${id}:${action}`);
    setMessage(null);
    try {
      const res = await fetch(`/api/public/cita/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: id, action }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar tu respuesta.");
      setItems((list) =>
        list.map((a) => (a.id === id ? { ...a, status: j.status, canAct: j.status !== "CANCELLED", canCancel: j.status !== "CANCELLED" && a.canCancel, canReschedule: j.status !== "CANCELLED" && a.canReschedule } : a)),
      );
      setMessage({ tone: "ok", text: action === "confirm" ? "¡Listo! Tu cita quedó confirmada. Te esperamos." : "Tu cita quedó cancelada. Gracias por avisarnos." });
      setAsking(null);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "No se pudo guardar tu respuesta." });
    } finally {
      setBusy(null);
    }
  };

  const reschedule = async (id: string, startAt: string, doctorId: string) => {
    const res = await fetch(`/api/public/cita/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId: id, action: "reschedule", newStartAt: startAt, doctorId }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo cambiar la hora.");
    setItems((list) => list.map((a) => (a.id === id ? { ...a, startAt: j.startAt, endAt: j.endAt, status: "CONFIRMED" } : a)));
    setMoving(null);
    setMessage({ tone: "ok", text: `¡Listo! Tu cita quedó para el ${dayLabel(j.startAt).toLowerCase().replace(",", "")} a las ${timeLabel(j.startAt)}. Te esperamos.` });
  };

  const tel = clinic.phone?.replace(/[^\d+]/g, "");

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm text-ink-3">{clinic.name}</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-ink">Hola, {patientFirstName}</h1>
        <p className="mt-1 text-[15px] text-ink-2">
          {items.length === 0
            ? "No tienes citas para ese día. Si cambiaste tu hora, te enviaremos el recordatorio de la nueva."
            : items.length > 1
              ? "Estas son tus citas:"
              : "Esta es tu cita:"}
        </p>
      </div>

      <ul className="flex flex-col gap-3">
        {items.map((a) => (
          <li key={a.id} className="rounded-2xl border border-line bg-surface-2 p-4">
            <p className="text-[15px] font-semibold text-ink">{dayLabel(a.startAt)}</p>
            <p className="text-[15px] text-ink">
              {timeLabel(a.startAt)} · {a.doctorName}
            </p>
            <p className={`mt-1 text-sm font-medium ${a.status === "CONFIRMED" ? "text-emerald-700" : a.status === "CANCELLED" ? "text-rose-700" : "text-ink-2"}`}>{STATUS[a.status] ?? a.status}</p>
            {a.videoLink && a.status !== "CANCELLED" ? (
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-sm text-ink-2">Es por videollamada. Conéctate 5 minutos antes desde un lugar tranquilo.</p>
                <a href={a.videoLink} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent-strong px-4 text-sm font-semibold text-white">
                  <Video size={15} aria-hidden /> Entrar a la videollamada
                </a>
              </div>
            ) : null}
            {a.canAct ? (
              moving === a.id ? (
                <RescheduleSlotPicker
                  slotsUrl={(from, doctorId) =>
                    `/api/public/cita/${encodeURIComponent(token)}/horas?appointmentId=${encodeURIComponent(a.id)}${from ? `&from=${from}` : ""}${doctorId ? `&doctorId=${encodeURIComponent(doctorId)}` : ""}`
                  }
                  onSubmit={(startAt, doctorId) => reschedule(a.id, startAt, doctorId)}
                  onClose={() => setMoving(null)}
                />
              ) : asking === a.id ? (
                <div className="mt-3 rounded-xl bg-rose-50 p-3">
                  <p className="text-sm text-rose-800">¿Seguro que quieres cancelar esta cita? La hora quedará libre para otra persona.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void act(a.id, "cancel")} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                      {busy === `${a.id}:cancel` ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <CalendarX2 size={15} aria-hidden />} Sí, cancelar
                    </button>
                    <button type="button" onClick={() => setAsking(null)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink">
                      No, volver
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {a.status !== "CONFIRMED" ? (
                    <button type="button" onClick={() => void act(a.id, "confirm")} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                      {busy === `${a.id}:confirm` ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <CalendarCheck2 size={15} aria-hidden />} Confirmar
                    </button>
                  ) : null}
                  {a.canReschedule ? (
                    <button type="button" onClick={() => { setMoving(a.id); setMessage(null); }} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink disabled:opacity-60">
                      <CalendarClock size={15} aria-hidden /> Cambiar hora
                    </button>
                  ) : null}
                  {a.canCancel ? (
                    <button type="button" onClick={() => setAsking(a.id)} disabled={busy !== null} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink disabled:opacity-60">
                      Cancelar cita
                    </button>
                  ) : null}
                </div>
              )
            ) : null}
          </li>
        ))}
      </ul>

      {message ? (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-sm ${message.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
          {message.text}
        </p>
      ) : null}

      <div className="border-t border-line pt-4 text-sm text-ink-2">
        <p className="font-medium text-ink">¿Necesitas ayuda?</p>
        <p className="mt-0.5">Si no encuentras una hora que te sirva o ya no puedes cambiarla desde aquí, escríbenos o llámanos.</p>
        {tel ? (
          <a href={`tel:${tel}`} className="mt-2 inline-flex items-center gap-1.5 font-semibold text-accent-strong">
            <Phone size={15} aria-hidden /> {clinic.phone}
          </a>
        ) : null}
        {clinic.address ? <p className="mt-1 text-ink-3">{clinic.address}</p> : null}
      </div>
    </div>
  );
}

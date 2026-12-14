"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarClock, Check, Phone } from "lucide-react";
import RescheduleSlotPicker from "@/presentation/common/RescheduleSlotPicker";

type Props = { slug: string; id: string; status: string; canChange: boolean; canCancel?: boolean; canReschedule?: boolean; compact?: boolean };

/** Confirmar, cambiar la hora (F-015) o cancelar una cita propia. La cancelacion pide una segunda confirmacion en la misma tarjeta. */
export default function AppointmentActions({ slug, id, status, canChange, canCancel = canChange, canReschedule = false, compact }: Props) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (!canChange) {
    if (status !== "SCHEDULED" && status !== "CONFIRMED") return null;
    return (
      <p className="small" style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "center" }}>
        <Phone size={15} strokeWidth={1.8} />
        Para cambiarla ahora, llama a la clínica.
      </p>
    );
  }

  const send = async (action: "confirm" | "cancel") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/citas/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      setAsking(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos actualizar tu cita.");
    } finally {
      setBusy(false);
    }
  };

  const reschedule = async (startAt: string, doctorId: string) => {
    const res = await fetch(`/api/portal/${slug}/citas/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reschedule", newStartAt: startAt, doctorId }),
    });
    const data = await res.json().catch(() => null);
    // El selector muestra el error en su propia tarjeta.
    if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No pudimos cambiar tu hora.");
    const when = new Date(data.startAt ?? startAt);
    setMoving(false);
    setDone(
      `Listo: tu hora quedó para el ${new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(when)}.`
    );
    router.refresh();
  };

  const slotsUrl = (from: string | null, doctorId: string | null) => {
    const q = new URLSearchParams();
    if (from) q.set("from", from);
    if (doctorId) q.set("doctorId", doctorId);
    const qs = q.toString();
    return `/api/portal/${slug}/citas/${id}/horas${qs ? `?${qs}` : ""}`;
  };

  if (moving) {
    return (
      <div style={{ marginTop: 14 }}>
        <RescheduleSlotPicker slotsUrl={slotsUrl} onSubmit={reschedule} onClose={() => setMoving(false)} />
      </div>
    );
  }

  return (
    <div>
      {done ? (
        <p className="notice" style={{ marginTop: 14 }} role="status">
          {done}
        </p>
      ) : null}
      {asking ? (
        <div className="notice err" style={{ marginTop: 14, flexDirection: "column" }}>
          <span>¿Cancelar esta cita? Liberaremos la hora para otro paciente.</span>
          <div className="row">
            <button className="btn danger sm" type="button" disabled={busy} onClick={() => send("cancel")}>
              Sí, cancelar
            </button>
            <button className="btn quiet sm" type="button" disabled={busy} onClick={() => setAsking(false)}>
              Mantener mi cita
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {status === "SCHEDULED" ? (
            <button className="btn sm" type="button" disabled={busy} onClick={() => send("confirm")}>
              <Check size={16} strokeWidth={2} />
              Confirmar asistencia
            </button>
          ) : null}
          {!compact && canReschedule ? (
            <button className="btn quiet sm" type="button" disabled={busy} onClick={() => setMoving(true)}>
              <CalendarClock size={16} strokeWidth={2} />
              Cambiar hora
            </button>
          ) : null}
          {!compact && canCancel ? (
            <button className="btn danger sm" type="button" disabled={busy} onClick={() => setAsking(true)}>
              Cancelar
            </button>
          ) : null}
          {!compact && !canCancel ? (
            <span className="small" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <Phone size={15} strokeWidth={1.8} />
              Para cancelar ahora, llama a la clínica.
            </span>
          ) : null}
        </div>
      )}
      {error ? (
        <p className="small" style={{ color: "var(--zs-err-text)", marginTop: 8 }} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

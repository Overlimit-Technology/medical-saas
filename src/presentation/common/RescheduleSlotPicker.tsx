"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, ChevronRight, Loader2 } from "lucide-react";

/**
 * PA15 · Selector de horas para cambiar una cita (enlace del recordatorio y enlace personal). Pide las horas libres al
 * servidor, que usa el mismo cálculo que la reserva online, y muestra una semana a la vez.
 */
type Slot = { doctorId: string; date: string; time: string; startAt: string };
type Payload = { slots: Slot[]; doctors: Array<{ id: string; name: string }>; otherProfessional: boolean; currentDoctorId: string };

const TZ = "America/Santiago";
const dayTitle = (date: string) => {
  const s = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${date}T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const longLabel = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d).replace(",", "");
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${day} a las ${time}`;
};
const nextDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export default function RescheduleSlotPicker({
  slotsUrl,
  onSubmit,
  onClose,
}: {
  /** URL de las horas libres para un día de inicio (null = desde hoy) y un profesional (si la sede lo permite). */
  slotsUrl: (from: string | null, doctorId: string | null) => string;
  onSubmit: (startAt: string, doctorId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [from, setFrom] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  // La función puede cambiar en cada render del padre: se guarda en una referencia para no recargar sin fin.
  const urlFor = useRef(slotsUrl);
  urlFor.current = slotsUrl;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPicked(null);
    try {
      const res = await fetch(urlFor.current(from, doctorId), { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudieron cargar las horas.");
      setData(j as Payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las horas.");
    } finally {
      setLoading(false);
    }
  }, [from, doctorId]);

  useEffect(() => {
    void load();
  }, [load]);

  const byDay = new Map<string, Slot[]>();
  for (const s of data?.slots ?? []) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  const days = Array.from(byDay.keys()).sort();
  const lastDay = days[days.length - 1] ?? from;

  const submit = async () => {
    if (!picked) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(picked.startAt, picked.doctorId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar la hora.");
      // La hora pudo ocuparse mientras se elegía: se vuelven a pedir.
      void load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-line bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <CalendarClock size={15} aria-hidden /> Elige tu hora nueva
        </p>
        <button type="button" onClick={onClose} className="text-sm font-medium text-ink-2 underline">
          Volver
        </button>
      </div>

      {data?.otherProfessional && data.doctors.length > 1 ? (
        <label className="mt-2 flex items-center gap-2 text-sm text-ink-2">
          Profesional
          <select
            className="min-w-0 flex-1 rounded-full border border-line bg-white px-3 py-1.5 text-sm text-ink"
            value={doctorId ?? ""}
            onChange={(e) => {
              setDoctorId(e.target.value || null);
              setFrom(null);
            }}
          >
            <option value="">Cualquiera</option>
            {data.doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <Loader2 size={15} className="animate-spin" aria-hidden /> Buscando horas libres…
        </p>
      ) : days.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">No hay horas libres en estos días.</p>
      ) : (
        <div className="mt-3 flex max-h-72 flex-col gap-3 overflow-y-auto pr-1">
          {days.map((day) => (
            <div key={day}>
              <p className="text-[13px] font-semibold text-ink">{dayTitle(day)}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {byDay.get(day)!.map((s) => {
                  const active = picked?.startAt === s.startAt && picked.doctorId === s.doctorId;
                  const name = data?.otherProfessional && !doctorId ? data.doctors.find((d) => d.id === s.doctorId)?.name : null;
                  return (
                    <button
                      key={`${s.doctorId}-${s.startAt}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPicked(s)}
                      className={`rounded-full border px-3 py-1 text-sm ${active ? "border-emerald-700 bg-emerald-700 font-semibold text-white" : "border-line bg-surface-2 text-ink"}`}
                    >
                      {s.time}
                      {name ? <span className="ml-1 text-xs opacity-80">· {name}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && lastDay ? (
        <button type="button" onClick={() => setFrom(nextDay(lastDay))} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-strong">
          Ver días siguientes <ChevronRight size={14} aria-hidden />
        </button>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}
        </p>
      ) : null}

      {picked ? (
        <div className="mt-3 rounded-lg bg-emerald-50 p-3">
          <p className="text-sm text-emerald-900">Tu cita pasará al {longLabel(picked.startAt)}.</p>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {saving ? <Loader2 size={15} className="animate-spin" aria-hidden /> : null} Cambiar a esta hora
          </button>
        </div>
      ) : null}
    </div>
  );
}

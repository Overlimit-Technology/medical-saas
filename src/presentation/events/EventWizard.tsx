"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Building2, ImagePlus, Loader2, MapPin, Trash2 } from "lucide-react";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { chileClock, EVENT_FREQUENCIES, frequencyLabel, type EventFrequency } from "@/lib/events/recurrence";
import Select from "@/presentation/common/Select";
import { cn } from "@/presentation/ui/cn";
import { btnClass, zs } from "@/presentation/ui/zs";
import { EventPreview } from "./EventCard";
import Modal from "./Modal";
import type { EventItem, EventOptions } from "./types";
import { useLeave } from "./useLeave";

type Draft = {
  location: "CLINIC" | "OTHER" | "";
  boxId: string;
  locationText: string;
  title: string;
  description: string;
  coverUrl: string | null;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  frequency: EventFrequency;
  hostId: string;
  capacity: string;
  campaignId: string;
};

const STEPS = ["Ubicación", "Información del evento", "Revisión"];
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
const pad = (n: number) => String(n).padStart(2, "0");

/** Minutos "de reloj" (sin zona) para sumar duraciones a una fecha y hora del formulario. */
const wallMinutes = (date: string, time: string) => {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) / 60_000;
};
const fromWall = (total: number) => {
  const iso = new Date(total * 60_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};

function defaultDraft(me: { id: string; role: string }): Draft {
  const now = new Date();
  let date = chileDateString(now);
  const hour = Number(chileClock(now).split(":")[0]);
  let start = `${pad(hour + 1)}:00`;
  if (hour >= 22) {
    date = fromWall(wallMinutes(date, "00:00") + 24 * 60).date;
    start = "10:00";
  }
  const end = fromWall(wallMinutes(date, start) + 60);
  return {
    location: "",
    boxId: "",
    locationText: "",
    title: "",
    description: "",
    coverUrl: null,
    startDate: date,
    startTime: start,
    endDate: end.date,
    endTime: end.time,
    frequency: "NONE",
    hostId: me.role === "DOCTOR" ? me.id : "",
    capacity: "",
    campaignId: "",
  };
}

function draftFrom(e: EventItem): Draft {
  const start = new Date(e.startAt);
  const end = new Date(e.endAt);
  return {
    location: e.location,
    boxId: e.boxId ?? "",
    locationText: e.locationText ?? "",
    title: e.title,
    description: e.description,
    coverUrl: e.coverUrl,
    startDate: chileDateString(start),
    startTime: chileClock(start),
    endDate: chileDateString(end),
    endTime: chileClock(end),
    frequency: e.frequency,
    hostId: e.hostId ?? "",
    capacity: e.capacity ? String(e.capacity) : "",
    campaignId: e.campaignId ?? "",
  };
}

const payloadOf = (d: Draft) => ({
  location: d.location as "CLINIC" | "OTHER",
  boxId: d.location === "CLINIC" ? d.boxId : null,
  locationText: d.location === "OTHER" ? d.locationText.trim() : null,
  title: d.title.trim(),
  description: d.description,
  coverUrl: d.coverUrl,
  startDate: d.startDate,
  startTime: d.startTime,
  endDate: d.endDate,
  endTime: d.endTime,
  frequency: d.frequency,
  hostId: d.hostId || null,
  capacity: d.capacity ? Number(d.capacity) : null,
  campaignId: d.campaignId || null,
});

function Label({ htmlFor, children, required }: { htmlFor?: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-600">
      {children}
      {required ? <span className="ml-0.5 text-rose-600">*</span> : null}
    </label>
  );
}

const timeOptions = (current: string) =>
  (TIMES.includes(current) ? TIMES : [...TIMES, current].sort()).map((t) => ({ value: t, label: t }));

/**
 * Crear o editar un evento en 3 pasos, como Discord: dónde es, de qué se trata y una vista previa.
 */
export default function EventWizard({
  open,
  initial,
  options,
  me,
  clinicName,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: EventItem | null;
  options: EventOptions;
  me: { id: string; role: string };
  clinicName: string;
  onClose: () => void;
  onSaved: (item: EventItem, created: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const [draft, setDraft] = useState<Draft>(() => (initial ? draftFrom(initial) : defaultDraft(me)));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [conflicts, setConflicts] = useState<{ total: number; items: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { touched, leave } = useLeave(onClose, "este evento");

  // Cada vez que se abre parte desde el paso 1 con los datos del evento (o en blanco).
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setDirection("next");
    setDraft(initial ? draftFrom(initial) : defaultDraft(me));
    setError(null);
    setConflicts(null);
    setSaving(false);
    touched.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);

  const set = (patch: Partial<Draft>) => {
    touched.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  };

  // Al mover el inicio, el término se mueve igual (se mantiene la duración).
  const setStart = (patch: Partial<Pick<Draft, "startDate" | "startTime">>) =>
    setDraft((d) => {
      const duration = Math.max(15, wallMinutes(d.endDate, d.endTime) - wallMinutes(d.startDate, d.startTime));
      const next = { ...d, ...patch };
      const end = fromWall(wallMinutes(next.startDate, next.startTime) + duration);
      return { ...next, endDate: end.date, endTime: end.time };
    });

  const endsAfterStart = wallMinutes(draft.endDate, draft.endTime) > wallMinutes(draft.startDate, draft.startTime);
  const step0Ready = draft.location === "CLINIC" ? Boolean(draft.boxId) : draft.location === "OTHER" ? draft.locationText.trim().length > 0 : false;
  const missing =
    step === 0
      ? !draft.location ? "Elige dónde será." : step0Ready ? null : draft.location === "CLINIC" ? "Elige la sala." : "Escribe el lugar."
      : step === 1
        ? !draft.title.trim() ? "Falta el nombre del evento." : !draft.startDate || !draft.startTime || !draft.endDate || !draft.endTime ? "Falta la fecha o la hora." : !endsAfterStart ? "El término tiene que ser después del inicio." : uploading ? "Espera a que suba la imagen." : null
        : null;
  const step1Ready = draft.title.trim().length > 0 && Boolean(draft.startDate && draft.startTime && draft.endDate && draft.endTime) && endsAfterStart;

  const boxName = options.boxes.find((b) => b.id === draft.boxId)?.name ?? "";
  const hostName = options.hosts.find((h) => h.id === draft.hostId)?.name ?? null;
  const frequencyOptions = useMemo(
    () => EVENT_FREQUENCIES.map((f) => ({ value: f, label: frequencyLabel(f, draft.startDate || chileDateString(new Date())) })),
    [draft.startDate]
  );

  const go = (to: number) => {
    setDirection(to > step ? "next" : "back");
    setError(null);
    setStep(to);
  };

  // Al llegar a la revisión se avisa si la sala o la persona a cargo ya tienen algo en esas fechas.
  useEffect(() => {
    if (!open || step !== 2) return;
    let alive = true;
    setConflicts(null);
    fetch("/api/events/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payloadOf(draft), ...(initial ? { excludeEventId: initial.id } : {}) }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (alive && j.ok) setConflicts({ total: j.total, items: j.items });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  const uploadCover = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/events/cover", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo subir la imagen.");
      set({ coverUrl: json.url });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la imagen.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(initial ? `/api/events/${initial.id}` : "/api/events", {
        method: initial ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(initial ? { action: "update", ...payloadOf(draft) } : payloadOf(draft)),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo guardar el evento.");
      onSaved(json.item as EventItem, !initial);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el evento.");
      setSaving(false);
    }
  };

  const startIso = (() => {
    try {
      return chileLocalToDate(draft.startDate, draft.startTime).toISOString();
    } catch {
      return new Date().toISOString();
    }
  })();
  const endIso = (() => {
    try {
      return chileLocalToDate(draft.endDate, draft.endTime).toISOString();
    } catch {
      return startIso;
    }
  })();

  const LOCATIONS = [
    { value: "CLINIC" as const, icon: Building2, label: "En la clínica", hint: "Una sala o box de la sede. Queda bloqueado en la agenda mientras dura." },
    { value: "OTHER" as const, icon: MapPin, label: "Otro lugar", hint: "Una dirección, un enlace de videollamada o cualquier otro lugar." },
  ];

  return (
    <Modal open={open} onClose={() => void leave()} label={initial ? "Editar evento" : "Crear evento"} width={560}>
      {/* Barra de progreso de 3 tramos, como Discord. */}
      <div className="grid grid-cols-3 gap-2 px-6 pt-6 max-sm:px-5">
        {STEPS.map((label, i) => (
          <div key={label} className="min-w-0">
            <div className={cn("h-1 rounded-full transition-colors duration-300", i <= step ? "bg-accent" : "bg-slate-900/10")} />
            <p className={cn("mt-1.5 truncate text-[11.5px] font-medium", i === step ? "text-accent-strong" : "text-slate-500")}>{label}</p>
          </div>
        ))}
      </div>

      <div key={step} className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-4 max-sm:px-5", direction === "next" ? "zs-step-next" : "zs-step-back")}>
        {step === 0 ? (
          <>
            <h2 className="font-display text-[21px] font-bold tracking-[-0.4px] text-slate-900">¿Dónde es tu evento?</h2>
            <p className="mt-1 text-[14px] text-slate-600">Para que nadie se pierda por el camino.</p>
            <div role="radiogroup" aria-label="Dónde es tu evento" className="mt-4 flex flex-col gap-2.5">
              {LOCATIONS.map((o) => {
                const selected = draft.location === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set({ location: o.value })}
                    className={cn(
                      "flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition",
                      selected ? "border-accent bg-accent-mist ring-2 ring-accent/25" : "border-line bg-[#ffffff] hover:border-slate-400"
                    )}
                  >
                    <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2", selected ? "border-accent" : "border-slate-300")}>
                      {selected ? <span className="h-2.5 w-2.5 rounded-full bg-accent" /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                        <o.icon className="h-4 w-4 text-slate-600" /> {o.label}
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-slate-600">{o.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {draft.location === "CLINIC" ? (
              <div className="mt-5">
                <Label required>Selecciona una sala</Label>
                {options.boxes.length ? (
                  <Select
                    value={draft.boxId}
                    onChange={(v) => set({ boxId: v })}
                    options={options.boxes.map((b) => ({ value: b.id, label: b.name }))}
                    placeholder="Elige la sala o box"
                    ariaLabel="Sala o box del evento"
                  />
                ) : (
                  <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
                    Esta sede no tiene salas o boxes activos. Agrégalos en Configuración → Boxes, o elige «Otro lugar».
                  </p>
                )}
              </div>
            ) : null}
            {draft.location === "OTHER" ? (
              <div className="mt-5">
                <Label htmlFor="event-place" required>Ingresa una ubicación</Label>
                <input
                  id="event-place"
                  value={draft.locationText}
                  onChange={(e) => set({ locationText: e.target.value })}
                  maxLength={200}
                  placeholder="Dirección o enlace de la videollamada"
                  className={zs.input}
                  autoFocus
                />
              </div>
            ) : null}
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h2 className="font-display text-[21px] font-bold tracking-[-0.4px] text-slate-900">¿En qué se centra tu evento?</h2>
            <p className="mt-1 text-[14px] text-slate-600">Rellena los detalles de tu evento.</p>
            <div className="mt-4 flex flex-col gap-4">
              <div>
                <Label htmlFor="event-title" required>Tema del evento</Label>
                <input
                  id="event-title"
                  value={draft.title}
                  onChange={(e) => set({ title: e.target.value })}
                  maxLength={100}
                  placeholder="¿De qué va tu evento?"
                  className={zs.input}
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="event-start-date" required>Fecha de inicio</Label>
                  <DateField id="event-start-date" value={draft.startDate} onChange={(v) => v && setStart({ startDate: v })} allowClear={false} />
                </div>
                <div>
                  <Label required>Hora de inicio</Label>
                  <Select value={draft.startTime} onChange={(v) => setStart({ startTime: v })} options={timeOptions(draft.startTime)} ariaLabel="Hora de inicio" searchable />
                </div>
                <div>
                  <Label htmlFor="event-end-date" required>Fecha de término</Label>
                  <DateField id="event-end-date" value={draft.endDate} min={draft.startDate} onChange={(v) => v && set({ endDate: v })} allowClear={false} />
                </div>
                <div>
                  <Label required>Hora de término</Label>
                  <Select value={draft.endTime} onChange={(v) => set({ endTime: v })} options={timeOptions(draft.endTime)} ariaLabel="Hora de término" searchable />
                </div>
              </div>
              {!endsAfterStart ? <p className="-mt-2 text-[12.5px] text-rose-700">El término tiene que ser después del inicio.</p> : null}
              <div>
                <Label required>Frecuencia del evento</Label>
                <Select value={draft.frequency} onChange={(v) => set({ frequency: v as EventFrequency })} options={frequencyOptions} ariaLabel="Frecuencia del evento" searchable={false} />
              </div>
              <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                <div>
                  <Label>A cargo</Label>
                  <Select
                    value={draft.hostId}
                    onChange={(v) => set({ hostId: v })}
                    options={[{ value: "", label: "Nadie en particular" }, ...options.hosts.map((h) => ({ value: h.id, label: h.name, hint: h.role }))]}
                    ariaLabel="Persona a cargo"
                  />
                </div>
                <div>
                  <Label htmlFor="event-capacity">Cupos por fecha</Label>
                  <input
                    id="event-capacity"
                    type="number"
                    min={1}
                    max={10000}
                    inputMode="numeric"
                    value={draft.capacity}
                    onChange={(e) => set({ capacity: e.target.value.replace(/[^\d]/g, "").slice(0, 5) })}
                    placeholder="Sin límite"
                    className={zs.input}
                  />
                </div>
              </div>
              {options.campaigns.length ? (
                <div>
                  <Label>Campaña</Label>
                  <Select
                    value={draft.campaignId}
                    onChange={(v) => set({ campaignId: v })}
                    options={[{ value: "", label: "Sin campaña" }, ...options.campaigns.map((c) => ({ value: c.id, label: c.name }))]}
                    ariaLabel="Campaña del evento"
                  />
                </div>
              ) : null}
              <div>
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="event-description">Descripción</Label>
                  <span className="text-[11.5px] tabular-nums text-slate-400">{draft.description.length}/1000</span>
                </div>
                <textarea
                  id="event-description"
                  value={draft.description}
                  onChange={(e) => set({ description: e.target.value.slice(0, 1000) })}
                  rows={4}
                  placeholder="Cuéntales a los demás de qué va tu evento. Puedes usar líneas nuevas y enlaces."
                  className={`${zs.input} resize-y`}
                />
              </div>
              <div>
                <Label>Imagen de portada</Label>
                <p className="-mt-0.5 mb-2.5 text-[13px] text-slate-600">Recomendamos una imagen de, al menos, 800 px de ancho y 320 px de alto.</p>
                {draft.coverUrl ? (
                  <div className="relative overflow-hidden rounded-2xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={draft.coverUrl} alt="Portada del evento" className="aspect-[5/2] w-full object-cover" />
                    <div className="absolute right-2 top-2 flex gap-1.5">
                      <button type="button" onClick={() => fileRef.current?.click()} className={btnClass("quiet", "sm", "h-8 px-3 text-[12.5px]")}>
                        <ImagePlus className="h-3.5 w-3.5" /> Cambiar
                      </button>
                      <button type="button" onClick={() => set({ coverUrl: null })} className={btnClass("danger", "sm", "h-8 px-3 text-[12.5px]")}>
                        <Trash2 className="h-3.5 w-3.5" /> Quitar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className={btnClass("primary", "sm")}>
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                    {uploading ? "Subiendo…" : "Subir imagen de portada"}
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadCover(file);
                  }}
                />
              </div>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="overflow-hidden rounded-[22px] border border-white/80 bg-white/60">
              <EventPreview
                now={new Date()}
                event={{
                  title: draft.title,
                  description: draft.description,
                  coverUrl: draft.coverUrl,
                  location: draft.location || "OTHER",
                  locationLabel: draft.location === "CLINIC" ? [boxName, clinicName].filter(Boolean).join(" · ") : draft.locationText,
                  hostName,
                  status: "SCHEDULED",
                  next: { startAt: startIso, endAt: endIso },
                  live: false,
                  startAt: startIso,
                  frequency: draft.frequency,
                  frequencyLabel: frequencyLabel(draft.frequency, draft.startDate),
                  taken: 0,
                  capacity: draft.capacity ? Number(draft.capacity) : null,
                }}
              />
            </div>
            <h2 className="mt-5 text-center font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">Aquí tienes una vista previa de tu evento.</h2>
            <p className="mt-1 text-center text-[13.5px] text-slate-600">
              {initial ? "Los cambios se ven de inmediato en la página de inscripción." : "Apenas lo crees, el enlace de inscripción queda listo para compartir."}
            </p>
            {conflicts && conflicts.total > 0 ? (
              <div className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-[13px] text-amber-900" role="status">
                <p className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4" /> Se cruza con la agenda
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {conflicts.items.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                {conflicts.total > conflicts.items.length ? <p className="mt-1">Y {conflicts.total - conflicts.items.length} más.</p> : null}
                <p className="mt-1.5 text-amber-800">Puedes crearlo igual; esas citas no se mueven solas.</p>
              </div>
            ) : null}
          </>
        ) : null}

        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700" role="alert">{error}</p> : null}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-900/[0.06] px-6 py-4 max-sm:px-5">
        {step > 0 ? (
          <button type="button" onClick={() => go(step - 1)} className="rounded-full px-2 py-1 text-[14px] font-medium text-slate-600 transition hover:text-slate-900">
            Atrás
          </button>
        ) : null}
        {missing ? <p className="min-w-0 text-[13px] text-slate-600" role="status">{missing}</p> : null}
        <div className="ml-auto flex shrink-0 gap-2">
          <button type="button" onClick={() => void leave()} className={btnClass("quiet", "sm")}>
            Cancelar
          </button>
          {step < 2 ? (
            <button type="button" onClick={() => go(step + 1)} disabled={step === 0 ? !step0Ready : !step1Ready || uploading} className={btnClass("primary", "sm")}>
              Siguiente
            </button>
          ) : (
            <button type="button" onClick={() => void submit()} disabled={saving} className={btnClass("primary", "sm")}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {saving ? (initial ? "Guardando…" : "Creando…") : initial ? "Guardar cambios" : "Crear evento"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

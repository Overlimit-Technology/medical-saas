"use client";

import type { ComponentProps } from "react";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { useCallback, useEffect, useRef, useState } from "react";
import { Hourglass, Loader2, Send, Trash2, UserPlus } from "lucide-react";
import { Button, DateField, Field, Input, Select, SidePanel, Textarea, useToast } from "@/presentation/ui";
import { useClinicEvents } from "@/presentation/recepcion/useClinicEvents";
import { areasIn, type Area } from "@/lib/booking/areas";

/**
 * PA16 · Lista de espera de la sede: inscribir pacientes que quieren una hora antes, verlos por día y ofrecerles a mano
 * una hora libre. Cuando una cita se cancela o se mueve, el sistema ofrece el cupo solo (WaitlistService.onSlotFreed).
 */
type Entry = {
  id: string;
  patientName: string;
  patientPhone: string | null;
  doctorId: string | null;
  doctorName: string;
  fromDate: string;
  toDate: string;
  timePreference: string;
  priority: number;
  notes: string | null;
  status: string;
};
type PatientHit = { id: string; firstName: string; lastName: string; run?: string | null };
type Slot = { doctorId: string; time: string; startAt: string; minutes: number };
type Doctors = Array<{ id: string; name: string; area?: Area }>;

const PREF: Record<string, string> = { any: "Cualquier hora", morning: "Mañana", afternoon: "Tarde" };
const PRIORITY: Record<number, string> = { 0: "Normal", 1: "Alta", 2: "Urgente" };
const shortDate = (d: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${d}T12:00:00Z`));
const range = (a: string, b: string) => (a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`);

export function useWaitlistCount(date: string, enabled: boolean) {
  const [count, setCount] = useState<number | null>(null);
  const load = useCallback(async () => {
    if (!enabled) return;
    const j = await fetch(`/api/waitlist?date=${date}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    setCount(j?.ok ? (j.items as unknown[]).length : null);
  }, [date, enabled]);
  useEffect(() => {
    void load();
  }, [load]);
  return { count, reload: load };
}

function WaitlistPanelInner({
  open,
  onClose,
  date,
  doctors,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  date: string;
  doctors: Doctors;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [onlyDay, setOnlyDay] = useState(true);
  const [items, setItems] = useState<Entry[] | null>(null);
  const [recovered, setRecovered] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [offering, setOffering] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/waitlist${onlyDay ? `?date=${date}` : ""}`, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo cargar la lista de espera.");
      setItems(j.items);
      setRecovered(j.recovered30d ?? 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la lista de espera.");
    }
  }, [date, onlyDay]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  useClinicEvents(["appointments"], () => {
    if (open) void load();
  });

  const remove = async (id: string) => {
    const res = await fetch(`/api/waitlist/${id}`, { method: "DELETE" });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.ok) return toast({ tone: "error", message: j?.error ?? "No se pudo sacar de la lista." });
    toast({ tone: "success", message: "Salió de la lista de espera." });
    void load();
    onChanged();
  };

  return (
    <SidePanel open={open} onClose={onClose} title="Lista de espera" description="Pacientes que quieren una hora antes. Si se libera un cupo que les calza, el sistema se lo ofrece por mensaje y el primero que lo toma se queda con él." width={520}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-2">
            Horas recuperadas en 30 días: <span className="font-semibold text-ink">{recovered}</span>
          </p>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={onlyDay} onChange={(e) => setOnlyDay(e.target.checked)} /> Solo los que sirven el {shortDate(date)}
          </label>
        </div>

        {adding ? (
          <AddForm
            date={date}
            doctors={doctors}
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              toast({ tone: "success", message: "Quedó en la lista de espera." });
              void load();
              onChanged();
            }}
          />
        ) : (
          <Button icon={UserPlus} variant="secondary" onClick={() => setAdding(true)}>
            Inscribir paciente
          </Button>
        )}

        {error ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}
        {items === null && !error ? (
          <p className="flex items-center gap-2 text-sm text-ink-2"><Loader2 size={15} className="animate-spin" aria-hidden /> Cargando…</p>
        ) : items && items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-2">{onlyDay ? "Nadie en espera para este día." : "La lista de espera está vacía."}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items?.map((e) => (
              <li key={e.id} className="rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{e.patientName}</p>
                    <p className="text-xs text-ink-2">
                      {e.doctorName} · {range(e.fromDate, e.toDate)} · {PREF[e.timePreference] ?? e.timePreference}
                    </p>
                    {e.notes ? <p className="mt-1 text-xs text-ink-3">{e.notes}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {e.priority > 0 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{PRIORITY[e.priority]}</span> : null}
                    {e.status === "OFFERED" ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">Oferta enviada</span> : null}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={Send} onClick={() => setOffering(offering === e.id ? null : e.id)}>
                    Ofrecer hora
                  </Button>
                  <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void remove(e.id)}>
                    Quitar
                  </Button>
                </div>
                {offering === e.id ? (
                  <OfferPicker
                    entryId={e.id}
                    date={date < e.fromDate ? e.fromDate : date}
                    doctors={doctors}
                    onSent={(sent) => {
                      setOffering(null);
                      toast({ tone: sent ? "success" : "error", message: sent ? "Le enviamos la hora. Si la toma, aparece sola en la agenda." : "No se pudo enviar: revisa que tenga teléfono o correo." });
                      void load();
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SidePanel>
  );
}

/** PA16 · Botón del encabezado de la ficha: inscribe a este paciente en la lista de espera. */
export function WaitlistAddButton({ patient }: { patient: PatientHit }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [doctors, setDoctors] = useState<Doctors | null>(null);
  useEffect(() => {
    if (!open || doctors) return;
    fetch("/api/agenda/contexto", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setDoctors(j?.ok ? (j.data?.doctors ?? []) : []))
      .catch(() => setDoctors([]));
  }, [open, doctors]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
  return (
    <>
      <Button variant="secondary" icon={Hourglass} onClick={() => setOpen(true)}>
        Lista de espera
      </Button>
      <SidePanel open={open} onClose={() => setOpen(false)} title="Inscribir en la lista de espera" description="Si se libera una hora que le calce, le llega una oferta por mensaje y la toma con un toque.">
        {doctors ? (
          <AddForm
            date={today}
            doctors={doctors}
            fixedPatient={patient}
            onCancel={() => setOpen(false)}
            onSaved={() => {
              setOpen(false);
              toast({ tone: "success", message: "Quedó en la lista de espera." });
            }}
          />
        ) : (
          <p className="flex items-center gap-2 text-sm text-ink-2"><Loader2 size={15} className="animate-spin" aria-hidden /> Cargando…</p>
        )}
      </SidePanel>
    </>
  );
}

function AddForm({
  date,
  doctors,
  fixedPatient,
  onCancel,
  onSaved,
}: {
  date: string;
  doctors: Doctors;
  fixedPatient?: PatientHit;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PatientHit[] | null>(null);
  const [patient, setPatient] = useState<PatientHit | null>(fixedPatient ?? null);
  // «Cualquiera» es siempre alguien de la misma atención: una hora de psicología no le sirve a quien espera kinesiología.
  const areas = areasIn(doctors.flatMap((d) => (d.area ? [{ area: d.area }] : [])));
  const anyone = areas.length > 1 ? areas.map((a) => ({ value: `area:${a.key}`, label: `Cualquiera de ${a.name}` })) : [{ value: "", label: "Cualquiera" }];
  const [doctorId, setDoctorId] = useState(anyone.length === 1 ? "" : "none");
  const [fromDate, setFromDate] = useState(date);
  const [toDate, setToDate] = useState(date);
  const [pref, setPref] = useState("any");
  const [priority, setPriority] = useState("0");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) window.clearTimeout(timer.current);
    if (q.trim().length < 2) return setHits(null);
    timer.current = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=6`, { cache: "no-store" }).catch(() => null);
      const j = await res?.json().catch(() => null);
      setHits(res?.ok && j?.ok ? j.items : []);
    }, 200);
  };

  const save = async () => {
    if (!patient) return setError("Elige un paciente.");
    if (doctorId === "none") return setError("Elige con quién quiere la hora.");
    if (!fromDate || !toDate) return setError("Indica desde y hasta qué día le sirve.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patient.id, ...(doctorId.startsWith("area:") ? { doctorId: null, area: doctorId.slice(5) } : { doctorId: doctorId || null }), fromDate, toDate, timePreference: pref, priority: Number(priority), notes: notes.trim() || null }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo inscribir.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo inscribir.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2 p-3">
      {patient ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
          <span className="truncate text-sm font-medium text-ink">{patient.firstName} {patient.lastName}</span>
          {fixedPatient ? null : <button type="button" className="text-sm text-ink-2 underline" onClick={() => setPatient(null)}>Cambiar</button>}
        </div>
      ) : (
        <Field label="Paciente">
          <Input value={query} onChange={(e) => search(e.target.value)} placeholder="Nombre o RUT" autoComplete="off" />
        </Field>
      )}
      {!patient && hits ? (
        <ul className="overflow-hidden rounded-lg border border-line bg-white">
          {hits.length === 0 ? <li className="px-3 py-2 text-sm text-ink-2">Sin resultados.</li> : null}
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => { setPatient(h); setHits(null); }} className="flex min-h-[44px] w-full items-center gap-3 px-3 text-left text-sm hover:bg-surface-2">
                <span className="min-w-0 flex-1 truncate font-medium">{h.firstName} {h.lastName}</span>
                <span className="text-xs text-ink-3">{h.run}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Field label="Profesional">
        <Select value={doctorId} onChange={setDoctorId} placeholder="Elige" options={[...anyone, ...doctors.map((d) => ({ value: d.id, label: d.name, hint: d.area?.name }))]} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Desde">
          <DateField value={fromDate} onChange={setFromDate} allowClear={false} />
        </Field>
        <Field label="Hasta">
          <DateField value={toDate} onChange={setToDate} min={fromDate} allowClear={false} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Horario">
          <Select value={pref} onChange={setPref} options={Object.entries(PREF).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Prioridad">
          <Select value={priority} onChange={setPriority} options={Object.entries(PRIORITY).map(([value, label]) => ({ value, label }))} />
        </Field>
      </div>
      <Field label="Nota" optional>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="Ej.: solo puede después del trabajo" />
      </Field>
      {error ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}
      <div className="flex gap-2">
        <Button onClick={() => void save()} loading={saving}>Inscribir</Button>
        <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

function OfferPicker({ entryId, date, doctors, onSent }: { entryId: string; date: string; doctors: Doctors; onSent: (sent: boolean) => void }) {
  const [day, setDay] = useState(date);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSlots(null);
    setError(null);
    fetch(`/api/waitlist/${entryId}?date=${day}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (!j?.ok) throw new Error(j?.error ?? "No se pudieron cargar las horas.");
        setSlots(j.slots);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "No se pudieron cargar las horas."));
    return () => {
      cancelled = true;
    };
  }, [entryId, day]);

  const send = async (s: Slot) => {
    setSending(`${s.doctorId}-${s.startAt}`);
    setError(null);
    try {
      const res = await fetch(`/api/waitlist/${entryId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startAt: s.startAt, doctorId: s.doctorId, minutes: s.minutes }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo enviar la oferta.");
      onSent(Number(j.sent ?? 0) > 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar la oferta.");
    } finally {
      setSending(null);
    }
  };

  const name = (id: string) => doctors.find((d) => d.id === id)?.name ?? "";

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg bg-surface-2 p-2">
      <div className="max-w-[220px]">
        <DateField value={day} onChange={(v) => v && setDay(v)} allowClear={false} aria-label="Día de la hora a ofrecer" />
      </div>
      {error ? <p role="alert" className="text-sm text-rose-800">{error}</p> : null}
      {slots === null && !error ? (
        <p className="flex items-center gap-2 text-sm text-ink-2"><Loader2 size={14} className="animate-spin" aria-hidden /> Buscando horas libres…</p>
      ) : slots && slots.length === 0 ? (
        <p className="text-sm text-ink-2">No hay horas libres ese día (se dejan al menos 2 horas de aviso).</p>
      ) : (
        <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
          {slots?.map((s) => (
            <button
              key={`${s.doctorId}-${s.startAt}`}
              type="button"
              disabled={sending !== null}
              onClick={() => void send(s)}
              title={`Ofrecer ${s.time}${name(s.doctorId) ? ` con ${name(s.doctorId)}` : ""}`}
              className="rounded-full border border-line bg-white px-3 py-1 text-sm text-ink hover:border-emerald-700 disabled:opacity-60"
            >
              {sending === `${s.doctorId}-${s.startAt}` ? <Loader2 size={13} className="inline animate-spin" aria-hidden /> : s.time}
              {name(s.doctorId) ? <span className="ml-1 text-xs text-ink-3">· {name(s.doctorId).split(" ")[0]}</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** PS03: waitlist depende del plan de la sede. */
export default function WaitlistPanel(props: ComponentProps<typeof WaitlistPanelInner>) {
  return (
    <PlanGate feature="waitlist">
      <WaitlistPanelInner {...props} />
    </PlanGate>
  );
}

"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, Plus, Repeat, Search, UserPlus, UserRound, Video, X } from "lucide-react";
import { Button, Chip, Field, Input, Select, DraftNotice, SidePanel, Textarea, formatCLP, useDraft } from "@/presentation/ui";
import { useFeature } from "@/presentation/plans/PlanGate";
import { VIDEO_LINK_HELP, readVideoLink, videoAppName } from "@/lib/agenda/videoCall";
import { refreshShell } from "@/presentation/shell/useShell";
import { DAY_NAMES } from "@/lib/clinic/hours";
import { treatmentsFor } from "@/lib/booking/areas";
import { weekdayOf } from "@/lib/chileTime";
import { chileMinutes, dateOf, dayBounds, hhmm, labelDay, parseHHMM, toInstant, worksAt } from "./time";
import { patientName, type AgendaAppointment, type AgendaContext } from "./types";

export type FormPrefill = { date: string; minutes: number; doctorId?: string; boxId?: string; patient?: PatientHit };

export type PatientHit = { id: string; firstName: string; lastName: string; run: string; phone: string | null };

const DURATIONS = [15, 30, 45, 60, 90];

/**
 * Agendar una cita (o un plan de varias sesiones) y mover una existente.
 * El paciente se busca por nombre o RUT; si no existe, se crea aquí mismo.
 */
export default function AppointmentForm({
  open,
  ctx,
  prefill,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  ctx: AgendaContext;
  prefill: FormPrefill | null;
  editing: AgendaAppointment | null;
  onClose: () => void;
  onSaved: (message: string, undo?: () => Promise<unknown>) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PatientHit[] | null>(null);
  const [patient, setPatient] = useState<PatientHit | null>(null);
  const [newPatient, setNewPatient] = useState(false);
  const [np, setNp] = useState({ run: "", firstName: "", lastName: "", phone: "", email: "" });
  const [doctorId, setDoctorId] = useState("");
  const [boxId, setBoxId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [treatmentId, setTreatmentId] = useState("");
  const [duration, setDuration] = useState(ctx.visitMinutes);
  // Mientras no se elija a mano, la duración es la del profesional.
  const [ownDuration, setOwnDuration] = useState(false);
  const { open: openMin, close: closeMin } = dayBounds(ctx, date || null);
  const [notes, setNotes] = useState("");
  // PA11: salas y equipos que reserva la cita (opcional).
  const [resourceIds, setResourceIds] = useState<string[]>([]);
  const [showResources, setShowResources] = useState(false);
  // PA08: por videollamada. Sin escribir otro enlace se usa el de siempre de quien atiende.
  const telemedicine = useFeature("telemedicine");
  const [video, setVideo] = useState(false);
  const [videoLink, setVideoLink] = useState("");
  const [plan, setPlan] = useState(false);
  const [sessions, setSessions] = useState("6");
  const [every, setEvery] = useState("7");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Sobrecupos: el horario choca con el profesional o el box y la clínica permite darlo igual.
  const [overbookOffer, setOverbookOffer] = useState<string | null>(null);
  const [overbookMax, setOverbookMax] = useState(0);
  const timer = useRef<number | null>(null);

  const draft = useDraft(
    open && !editing ? "cita:nueva" : null,
    { patient, newPatient, np, treatmentId, doctorId, boxId, date, time, duration, ownDuration, notes, resourceIds, video, videoLink },
    (v) => {
      setPatient(v.patient);
      setNewPatient(v.newPatient);
      setNp(v.np);
      setTreatmentId(v.treatmentId ?? "");
      setDoctorId(v.doctorId);
      setBoxId(v.boxId);
      setDate(v.date);
      setTime(v.time);
      setDuration(v.duration);
      setOwnDuration(v.ownDuration ?? false);
      setNotes(v.notes);
      setResourceIds(v.resourceIds);
      setVideo(v.video ?? false);
      setVideoLink(v.videoLink ?? "");
    },
  );
  const close = () => {
    draft.clear();
    onClose();
  };
  /** Lo que ya está cargado: con el panel abierto se puede seguir usando la agenda sin perder lo escrito. */
  const loaded = useRef<{ editing: string | null; prefill: FormPrefill | null } | null>(null);

  useEffect(() => {
    if (!open) {
      loaded.current = null;
      return;
    }
    const before = loaded.current;
    loaded.current = { editing: editing?.id ?? null, prefill };
    if (before && before.editing === (editing?.id ?? null)) {
      // Se eligió otro hueco en la agenda: cambia el horario y queda el resto.
      if (!editing && prefill && prefill !== before.prefill) {
        setDate(prefill.date);
        setTime(hhmm(prefill.minutes));
        if (prefill.doctorId) setDoctorId(prefill.doctorId);
        if (prefill.boxId) setBoxId(prefill.boxId);
        if (prefill.patient) setPatient(prefill.patient);
      }
      return;
    }
    setError(null);
    setSaving(false);
    setOverbookOffer(null);
    if (editing) {
      setPatient({ id: editing.patient.id, firstName: editing.patient.firstName, lastName: editing.patient.lastName, run: editing.patient.run ?? "", phone: editing.patient.phone ?? null });
      // Si ya no está en el equipo, o el box ya no se usa, hay que elegir de nuevo.
      setDoctorId(ctx.doctors.some((d) => d.id === editing.doctorId) ? editing.doctorId : "");
      setBoxId(ctx.boxes.some((b) => b.id === editing.boxId) ? editing.boxId : "");
      setDate(dateOf(editing.startAt));
      setTime(hhmm(chileMinutes(editing.startAt)));
      setTreatmentId(editing.treatment?.id ?? "");
      setDuration(Math.max(5, chileMinutes(editing.endAt) - chileMinutes(editing.startAt)));
      setOwnDuration(true);
      setNotes(editing.notes ?? "");
      setResourceIds((editing.resources ?? []).map((r) => r.id));
      setVideo(Boolean(editing.videoLink));
      const room = ctx.doctors.find((d) => d.id === editing.doctorId)?.videoLink;
      setVideoLink(editing.videoLink && editing.videoLink !== room ? editing.videoLink : "");
    } else {
      setQuery("");
      setHits(null);
      draft.load({
        patient: prefill?.patient ?? null,
        newPatient: false,
        np: { run: "", firstName: "", lastName: "", phone: "", email: "" },
        treatmentId: "",
        doctorId: prefill?.doctorId ?? (ctx.doctors.length === 1 ? ctx.doctors[0].id : ""),
        boxId: prefill?.boxId ?? (ctx.boxes.length === 1 ? ctx.boxes[0].id : ""),
        date: prefill?.date ?? "",
        time: prefill ? hhmm(prefill.minutes) : "",
        duration: ctx.visitMinutes,
        ownDuration: false,
        notes: "",
        resourceIds: [],
        video: false,
        videoLink: "",
      });
      setPlan(false);
    }
    setShowResources(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, prefill]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/clinic-settings/overbooking", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; maxPerDay?: number }) => {
        if (!cancelled && j?.ok && typeof j.maxPerDay === "number") setOverbookMax(j.maxPerDay);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Si cambia el horario, el profesional o el box, la oferta de sobrecupo ya no aplica.
  useEffect(() => {
    setOverbookOffer(null);
  }, [doctorId, boxId, date, time, duration]);

  const doctor = ctx.doctors.find((d) => d.id === doctorId);
  const usual = doctor?.minutes ?? ctx.visitMinutes;
  useEffect(() => {
    if (open && !ownDuration) setDuration(usual);
  }, [open, ownDuration, usual]);

  // Se muestran los tratamientos de ese profesional, o los profesionales que hacen ese tratamiento.
  const areaKeys = ctx.doctors.map((d) => d.area.key);
  const treatment = ctx.treatments.find((t) => t.id === treatmentId);
  const treatmentOptions = treatmentsFor(ctx.treatments, doctor?.area.key ?? null, areaKeys);
  const pickTreatment = (id: string) => {
    setTreatmentId(id);
    const area = ctx.treatments.find((t) => t.id === id)?.area;
    const able = area ? ctx.doctors.filter((d) => d.area.key === area) : [];
    if (!doctorId && able.length === 1) setDoctorId(able[0].id);
  };
  const pickDoctor = (id: string) => {
    setDoctorId(id);
    const area = ctx.doctors.find((d) => d.id === id)?.area.key ?? null;
    if (treatment && !treatmentsFor([treatment], area, areaKeys).length) setTreatmentId("");
  };

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) window.clearTimeout(timer.current);
    if (q.trim().length < 2) return setHits(null);
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=6`, { cache: "no-store" });
        const json = await res.json();
        setHits(res.ok && json.ok ? json.items : []);
      } catch {
        setHits([]);
      }
    }, 200);
  };

  const slots = useMemo(() => {
    const out: string[] = [];
    for (let m = openMin; m < closeMin; m += 15) out.push(hhmm(m));
    // Una cita tomada fuera del horario de ese día conserva su hora en la lista.
    if (time && !out.includes(time)) out.push(time);
    return out.sort();
  }, [openMin, closeMin, time]);

  // QA sesión 10: citas de ese día, para marcar las horas en que el profesional o el box ya están ocupados.
  const [dayItems, setDayItems] = useState<AgendaAppointment[]>([]);
  useEffect(() => {
    if (!open || !date) return setDayItems([]);
    let cancelled = false;
    const from = toInstant(date, 0).toISOString();
    const to = toInstant(date, 24 * 60).toISOString();
    fetch(`/api/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled) setDayItems(j?.ok ? j.items ?? [] : []);
      })
      .catch(() => !cancelled && setDayItems([]));
    return () => {
      cancelled = true;
    };
  }, [open, date]);

  const blocks = useMemo(() => (doctor && date ? worksAt(ctx, doctor.hours, date) : null), [ctx, doctor, date]);
  const dayOff = Boolean(doctor?.hours && blocks && !blocks.length && ctx.week?.[weekdayOf(date)]);
  const busyLabel = useMemo(() => {
    const map = new Map<string, string>();
    // Fuera de su horario se puede agendar igual (un favor, una urgencia), pero se avisa.
    if (doctor?.hours && blocks?.length) {
      for (const s of slots) {
        const m = parseHHMM(s, 0);
        if (!blocks.some(([from, to]) => m >= from && m + duration <= to)) map.set(s, "No atiende a esa hora");
      }
    }
    const active = dayItems.filter((a) => a.id !== editing?.id && a.status !== "CANCELLED" && a.status !== "NO_SHOW");
    for (const s of slots) {
      const m = parseHHMM(s, 0);
      for (const a of active) {
        const start = chileMinutes(a.startAt);
        const end = chileMinutes(a.endAt);
        if (m < end && m + duration > start) {
          if (doctorId && a.doctorId === doctorId) { map.set(s, "Profesional ocupado"); break; }
          if (boxId && a.boxId === boxId) { map.set(s, "Box ocupado"); break; }
        }
      }
    }
    return map;
  }, [dayItems, slots, duration, doctorId, doctor?.hours, blocks, boxId, editing?.id]);

  const save = async (asOverbook = false) => {
    setError(null);
    setOverbookOffer(null);
    if (!editing && !patient && !newPatient) return setError("Elige un paciente o agrega uno nuevo.");
    if (newPatient && (!np.run.trim() || !np.firstName.trim() || !np.lastName.trim())) return setError("Para un paciente nuevo escribe su RUT, nombre y apellido.");
    if (!doctorId) return setError("Elige el profesional.");
    if (!boxId) return setError("Elige el box.");
    if (!date || !time) return setError("Elige el día y la hora.");
    if (plan && !treatmentId) return setError("Para repetirla, elige a qué viene.");
    const online = video && !plan;
    if (online && videoLink.trim() && !readVideoLink(videoLink)) return setError("Ese enlace de videollamada no sirve. Copia la dirección completa; tiene que empezar con https://.");
    if (online && !videoLink.trim() && !doctor?.videoLink) return setError("Escribe el enlace de la videollamada.");
    const startMin = parseHHMM(time, openMin);
    const startAt = toInstant(date, startMin).toISOString();
    const endAt = toInstant(date, startMin + duration).toISOString();
    setSaving(true);
    try {
      if (editing) {
        const before = { startAt: editing.startAt, endAt: editing.endAt, doctorId: editing.doctorId, boxId: editing.boxId, notes: editing.notes, treatmentId: editing.treatment?.id ?? null, video: Boolean(editing.videoLink), videoLink: editing.videoLink ?? null };
        const res = await fetch(`/api/appointments/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          // Un sobrecupo puede seguir encima de otra cita al moverlo; si cae en un hueco libre, queda normal.
          body: JSON.stringify({ startAt, endAt, doctorId, boxId, treatmentId: treatmentId || null, notes: notes.trim() || null, isOverbook: asOverbook || editing.isOverbook === true, resourceIds, video: online, videoLink: online ? videoLink.trim() || null : null }),
        });
        const json = await res.json().catch(() => null);
        if (res.status === 409 && json?.overbookable && !asOverbook) return setOverbookOffer(String(json.error ?? ""));
        if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo mover la cita.");
        draft.clear();
        onSaved(`${json.item?.isOverbook ? "Sobrecupo" : "Cita"} de ${patientName(editing)} movida al ${labelDay(date).toLowerCase()}, ${time}.`, () =>
          fetch(`/api/appointments/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(before) }),
        );
        return;
      }

      let patientId = patient?.id ?? "";
      if (newPatient) {
        const res = await fetch("/api/patients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ run: np.run.trim(), firstName: np.firstName.trim(), lastName: np.lastName.trim(), phone: np.phone.trim() || null, email: np.email.trim() || null }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo crear el paciente.");
        patientId = json.item.id;
        // Queda elegido: si hay que reintentar (por ejemplo como sobrecupo) no se crea dos veces.
        setPatient({ id: json.item.id, firstName: np.firstName.trim(), lastName: np.lastName.trim(), run: np.run.trim(), phone: np.phone.trim() || null });
        setNewPatient(false);
      }

      if (plan) {
        const res = await fetch("/api/treatment-plans", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientId,
            name: `Plan de ${treatment?.name ?? "tratamiento"}`,
            treatmentIds: [treatmentId],
            doctorId,
            boxId,
            firstSessionStartAt: startAt,
            firstSessionEndAt: endAt,
            totalSessions: Number(sessions),
            frequencyDays: Number(every),
            appointmentNotes: notes.trim() || null,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo crear el plan.");
        draft.clear();
        onSaved(`Plan agendado: ${sessions} sesiones, cada ${every} días.`);
        return;
      }

      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, doctorId, boxId, treatmentId: treatmentId || null, startAt, endAt, notes: notes.trim() || null, isOverbook: asOverbook, ...(resourceIds.length ? { resourceIds } : {}), ...(online ? { video: true, videoLink: videoLink.trim() || null } : {}) }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 409 && json?.overbookable && !asOverbook) return setOverbookOffer(String(json.error ?? ""));
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo agendar.");
      const newId = json.item?.id as string | undefined;
      draft.clear();
      onSaved(
        `${json.item?.isOverbook ? "Sobrecupo" : "Cita"} de ${newPatient ? `${np.firstName.trim()} ${np.lastName.trim()}` : patient ? `${patient.firstName} ${patient.lastName}` : "el paciente"} agendada: ${labelDay(date).toLowerCase()}, ${time}.`,
        newId ? () => fetch(`/api/appointments/${newId}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Agendada por error (deshacer)" }) }) : undefined,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No se pudo guardar.";
      setError(/conflict|conflicto|ocupad/i.test(msg) ? `Ese horario no está libre. ${msg.replace(/^Conflicto de (agenda|cita)[.:]?\s*/i, "")}`.trim() : msg);
    } finally {
      setSaving(false);
      refreshShell();
    }
  };

  const able = treatment?.area && areaKeys.includes(treatment.area) ? ctx.doctors.filter((d) => d.area.key === treatment.area || d.id === doctorId) : ctx.doctors;
  const doctorOptions = able.map((d) => ({ value: d.id, label: d.name, hint: d.profession ?? undefined }));
  const boxOptions = ctx.boxes.map((b) => ({ value: b.id, label: b.name, hint: b.maintenance ? "En mantención" : undefined }));
  const resourceChoices = ctx.resources ?? [];
  const toggleResource = (id: string) => setResourceIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <SidePanel
      open={open}
      onClose={close}
      title={editing ? "Reprogramar o cambiar la cita" : "Agendar una cita"}
      description={editing ? patientName(editing) : "Busca al paciente por nombre o RUT. Si no existe, agrégalo aquí mismo."}
      notice={
        overbookOffer !== null ? (
          <div role="alert" className="rounded-xl border border-line bg-warning-soft px-3 py-3 text-sm text-ink">
            <p className="font-semibold">Ese horario ya está ocupado</p>
            <p className="mt-1 text-ink-2">
              {overbookOffer.replace(/^Conflicto de (agenda|cita)[.:]?\s*/i, "")} Puedes agendarla igual como <strong>sobrecupo</strong>: quedará marcada en la agenda.
              {overbookMax > 0 ? ` Máximo ${overbookMax} sobrecupo${overbookMax === 1 ? "" : "s"} por profesional al día.` : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" loading={saving} onClick={() => void save(true)}>Agendar como sobrecupo</Button>
              <Button size="sm" variant="ghost" onClick={() => setOverbookOffer(null)}>Elegir otro horario</Button>
            </div>
          </div>
        ) : error ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={close}>Cancelar</Button>
          <Button icon={CalendarPlus} loading={saving} onClick={() => void save()}>{editing ? "Guardar cambios" : plan ? "Agendar plan" : "Agendar"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <DraftNotice show={draft.restored} onDiscard={draft.discard} />
        {editing ? null : patient ? (
          <div className="flex items-center gap-3 rounded-xl border border-accent-strong/40 bg-accent-soft px-3 py-2.5">
            <UserRound className="h-5 w-5 text-accent-strong" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink">{patient.firstName} {patient.lastName}</span>
              <span className="block text-xs text-ink-2">{patient.run}{patient.phone ? ` · ${patient.phone}` : ""}</span>
            </span>
            <Button size="sm" variant="ghost" icon={X} onClick={() => setPatient(null)}>Cambiar</Button>
          </div>
        ) : newPatient ? (
          <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-medium text-ink">Paciente nuevo</legend>
            <Field label="RUT" required><Input value={np.run} onChange={(e) => setNp({ ...np, run: e.target.value })} placeholder="12.345.678-5" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nombre" required><Input value={np.firstName} onChange={(e) => setNp({ ...np, firstName: e.target.value })} /></Field>
              <Field label="Apellido" required><Input value={np.lastName} onChange={(e) => setNp({ ...np, lastName: e.target.value })} /></Field>
            </div>
            <Field label="Teléfono" optional hint="Para confirmarle la hora."><Input inputMode="tel" value={np.phone} onChange={(e) => setNp({ ...np, phone: e.target.value })} placeholder="+56 9 1234 5678" /></Field>
            <Field label="Correo" optional><Input type="email" value={np.email} onChange={(e) => setNp({ ...np, email: e.target.value })} /></Field>
            <Button size="sm" variant="ghost" onClick={() => setNewPatient(false)}>Buscar un paciente existente</Button>
          </fieldset>
        ) : (
          <div>
            <Field label="Paciente" hint="Escribe al menos 2 letras del nombre o los números del RUT.">
              <Input icon={Search} value={query} onChange={(e) => search(e.target.value)} placeholder="Ej: Ana Pérez o 12345678" autoFocus />
            </Field>
            {hits ? (
              <ul className="mt-2 overflow-hidden rounded-xl border border-line">
                {hits.length === 0 ? (
                  <li className="px-3 py-3 text-sm text-ink-2">No encontramos a nadie con «{query}».</li>
                ) : (
                  hits.map((h) => (
                    <li key={h.id}>
                      <button type="button" onClick={() => setPatient(h)} className="flex min-h-[48px] w-full items-center gap-3 px-3 text-left text-sm hover:bg-surface-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{h.firstName} {h.lastName}</span>
                        <span className="text-xs text-ink-3">{h.run}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            ) : null}
            <Button size="sm" variant="ghost" icon={UserPlus} className="mt-2" onClick={() => { setNewPatient(true); setNp((p) => ({ ...p, run: /\d/.test(query) ? query : "", firstName: /\d/.test(query) ? "" : query.split(" ")[0] ?? "", lastName: /\d/.test(query) ? "" : query.split(" ").slice(1).join(" ") })); }}>
              Agregar paciente nuevo
            </Button>
          </div>
        )}

        {ctx.treatments.length ? (
          <Field label="¿A qué viene?" optional hint={treatment ? undefined : "Así Cobrar ya trae el precio."}>
            <Select
              value={treatmentId}
              onChange={pickTreatment}
              placeholder="Elige"
              searchable={treatmentOptions.length > 8}
              options={[{ value: "", label: "Sin definir" }, ...treatmentOptions.map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) }))]}
            />
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Profesional"><Select value={doctorId} onChange={pickDoctor} options={doctorOptions} placeholder="Elige" /></Field>
          <Field label="Box"><Select value={boxId} onChange={setBoxId} options={boxOptions} placeholder="Elige" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Día"><DateField value={date} onChange={setDate} allowClear={false} /></Field>
          <Field label="Hora" hint={busyLabel.size ? "Las marcadas chocan con otra cita o son fuera de su horario." : undefined}><Select value={time} onChange={setTime} options={slots.map((s) => ({ value: s, label: s, hint: busyLabel.get(s) }))} placeholder="Elige" /></Field>
        </div>
        {dayOff && doctor ? (
          <p role="status" className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-ink">
            {doctor.name} no atiende los {DAY_NAMES[weekdayOf(date)].replace(/([^s])$/, "$1s")}. Puedes agendar igual si ya lo conversaron.
          </p>
        ) : null}
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">Duración</legend>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([...DURATIONS, usual, duration])).sort((a, b) => a - b).map((d) => <Chip key={d} label={`${d} min`} selected={duration === d} onClick={() => { setOwnDuration(true); setDuration(d); }} />)}
          </div>
        </fieldset>
        <Field label="Nota" optional>
          <Textarea rows={2} maxLength={250} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej: primera evaluación, viene con exámenes" />
        </Field>
        {resourceChoices.length > 0 && !plan && !showResources && !resourceIds.length ? (
          <button type="button" onClick={() => setShowResources(true)} className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-full px-2 text-sm font-semibold text-accent-strong hover:bg-accent-mist">
            <Plus className="h-4 w-4" aria-hidden /> Reservar también una sala o un equipo
          </button>
        ) : null}
        {resourceChoices.length > 0 && !plan && (showResources || resourceIds.length > 0) ? (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">Salas y equipos</legend>
            <div className="flex flex-wrap gap-2">
              {resourceChoices.map((r) => {
                const down = r.status === "MAINTENANCE";
                const on = resourceIds.includes(r.id);
                return <Chip key={r.id} label={down ? `${r.name} · en mantención` : r.name} selected={on} onClick={() => (down && !on ? undefined : toggleResource(r.id))} />;
              })}
            </div>
            {resourceChoices.filter((r) => r.overdue && resourceIds.includes(r.id)).map((r) => (
              <p key={r.id} role="status" className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-sm text-ink">{r.name} tiene la mantención vencida. Puedes agendar igual, pero avísale a quien ve los equipos.</p>
            ))}
            <p className="mt-1.5 text-xs text-ink-3">Se reservan con la cita: no se pueden usar en otra a la misma hora.</p>
          </fieldset>
        ) : null}

        {!plan && (telemedicine.allowed || video) ? (
          <div className="rounded-xl border border-line p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--rd-accent-strong))]" checked={video} onChange={(e) => setVideo(e.target.checked)} />
              <span className="flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink"><Video className="h-4 w-4" aria-hidden />Por videollamada</span>
                <span className="block text-xs text-ink-3">El paciente recibe el enlace en su correo y en el recordatorio.</span>
              </span>
            </label>
            {video ? (
              <div className="mt-3 flex flex-col gap-3">
                <Field label={doctor?.videoLink ? "Otro enlace" : "Enlace de la videollamada"} optional={Boolean(doctor?.videoLink)} hint={doctor?.videoLink ? `Si lo dejas vacío, se usa el de siempre de ${doctor.name} (${videoAppName(doctor.videoLink)}).` : doctor ? VIDEO_LINK_HELP : "Elige al profesional: si ya tiene uno guardado, se usa ese."}>
                  <Input inputMode="url" value={videoLink} onChange={(e) => setVideoLink(e.target.value)} placeholder="https://" />
                </Field>
                <p className="text-xs text-ink-3">El box queda tomado para quien atiende.</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {!editing ? (
          <div className="rounded-xl border border-line p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--rd-accent-strong))]" checked={plan} onChange={(e) => setPlan(e.target.checked)} />
              <span className="flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink"><Repeat className="h-4 w-4" aria-hidden />Repetir como plan de sesiones</span>
                <span className="block text-xs text-ink-3">Agenda todas las sesiones de una vez (por ejemplo, 10 de kinesiología).</span>
              </span>
            </label>
            {plan ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Sesiones"><Input inputMode="numeric" value={sessions} onChange={(e) => setSessions(e.target.value.replace(/\D/g, ""))} /></Field>
                <Field label="Cada cuántos días"><Input inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value.replace(/\D/g, ""))} /></Field>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </SidePanel>
  );
}

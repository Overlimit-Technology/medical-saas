"use client";

import type { ComponentProps } from "react";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CalendarX2, UserMinus, UserPlus, UsersRound } from "lucide-react";
import { Button, DateField, Field, Input, Select, SidePanel, Textarea, useToast } from "@/presentation/ui";
import { useConfirm } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { chileMinutes, dateOf, dayBounds, hhmm, labelDay, toInstant } from "./time";
import type { AgendaContext, AgendaGroupSession } from "./types";

/**
 * PA17 · Sesión grupal en la agenda: un bloque (profesional, box, hora) con cupo. Cada inscrito tiene su propia cita,
 * así que su llegada, su cobro y su atención se hacen desde el panel de su cita (se abre al tocar su nombre).
 */
type PatientHit = { id: string; firstName: string; lastName: string; run?: string | null };

const STATUS: Record<string, { label: string; tone: string }> = {
  SCHEDULED: { label: "Por confirmar", tone: "bg-amber-100 text-amber-900" },
  CONFIRMED: { label: "Confirmado", tone: "bg-emerald-100 text-emerald-900" },
  COMPLETED: { label: "Atendido", tone: "bg-slate-200 text-slate-800" },
  NO_SHOW: { label: "No vino", tone: "bg-rose-100 text-rose-900" },
};
const DURATIONS = [30, 45, 60, 90, 120];

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar.");
  return j;
}

function timeOptions(ctx: AgendaContext, date: string) {
  const { open, close } = dayBounds(ctx, date || null);
  const out: Array<{ value: string; label: string }> = [];
  for (let m = open; m < close; m += 15) out.push({ value: String(m), label: hhmm(m) });
  return out;
}

function usePatientSearch() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PatientHit[] | null>(null);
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
  return { query, hits, search, reset: () => { setQuery(""); setHits(null); } };
}

function GroupSessionPanelInner({
  session,
  ctx,
  onClose,
  onChanged,
  onOpenAppointment,
}: {
  session: AgendaGroupSession | null;
  ctx: AgendaContext;
  onClose: () => void;
  onChanged: () => void;
  onOpenAppointment: (appointmentId: string) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const finder = usePatientSearch();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({ date: "", minutes: "0", duration: "60", capacity: "2", boxId: "", title: "" });

  useEffect(() => {
    setError(null);
    setEditing(false);
    finder.reset();
    if (session) {
      const start = chileMinutes(session.startAt);
      setEdit({
        date: dateOf(session.startAt),
        minutes: String(start),
        duration: String(Math.round((new Date(session.endAt).getTime() - new Date(session.startAt).getTime()) / 60_000)),
        capacity: String(session.capacity),
        boxId: session.boxId,
        title: session.title,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  const times = useMemo(() => timeOptions(ctx, edit.date), [ctx, edit.date]);
  if (!session) return <SidePanel open={false} onClose={onClose} title="">{null}</SidePanel>;
  const s = session;
  const taken = s.capacity - s.seatsLeft;
  const canEdit = ctx.can.edit;
  const past = new Date(s.endAt) <= new Date();

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast({ tone: "success", message: ok });
      onChanged();
      refreshShell();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = (p: PatientHit) =>
    run("add", () => send(`/api/group-sessions/${s.id}/participants`, "POST", { patientId: p.id }), `${p.firstName} quedó inscrito.`).then((ok) => ok && finder.reset());

  const saveEdit = async () => {
    const start = Number(edit.minutes);
    const startAt = toInstant(edit.date, start);
    const endAt = toInstant(edit.date, start + Number(edit.duration));
    const ok = await run(
      "edit",
      () => send(`/api/group-sessions/${s.id}`, "PATCH", { title: edit.title, capacity: Number(edit.capacity), boxId: edit.boxId, startAt: startAt.toISOString(), endAt: endAt.toISOString() }),
      "Sesión actualizada. Las citas de los inscritos se movieron con ella.",
    );
    if (ok) setEditing(false);
  };

  const toggleOnline = (on: boolean) =>
    run("online", () => send(`/api/group-sessions/${s.id}`, "PATCH", { onlineBooking: on }), on ? "Los cupos libres se ofrecen en la reserva online." : "La sesión ya no aparece en la reserva online.");

  const cancelSession = async () => {
    const yes = await confirm({
      title: "¿Cancelar la sesión?",
      message: taken ? `Se cancelan las citas de ${taken} inscritos y se les avisa por mensaje.` : "No tiene inscritos.",
      confirmLabel: "Cancelar sesión",
      tone: "danger",
    });
    if (!yes) return;
    const ok = await run("cancel", () => send(`/api/group-sessions/${s.id}`, "DELETE", { reason: null }), "Sesión cancelada y avisos enviados.");
    if (ok) onClose();
  };

  return (
    <SidePanel
      open
      onClose={onClose}
      title={s.title}
      description={`${labelDay(dateOf(s.startAt))} · ${hhmm(chileMinutes(s.startAt))}–${hhmm(chileMinutes(s.endAt))} · ${s.doctorName} · ${s.boxName}`}
      width={520}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3">
          <UsersRound className="h-5 w-5 text-violet-700" aria-hidden />
          <p className="text-sm text-violet-950">
            <span className="font-semibold tabular-nums">{taken} de {s.capacity}</span> inscritos · {s.seatsLeft === 0 ? "sesión llena" : `quedan ${s.seatsLeft} cupos`}
          </p>
        </div>

        {canEdit && !past ? (
          <label className="flex items-start gap-2.5 rounded-xl border border-line px-4 py-3 text-sm text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={s.onlineBooking} disabled={busy === "online"} onChange={(e) => void toggleOnline(e.target.checked)} />
            <span>
              Ofrecer los cupos en la reserva online
              <span className="block text-xs text-ink-2">Los pacientes ven la sesión en tu página de reservas y toman un cupo con sus datos; recepción lo confirma.</span>
            </span>
          </label>
        ) : s.onlineBooking ? (
          <p className="text-xs text-ink-2">Esta sesión se ofrece en la reserva online.</p>
        ) : null}

        {error ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}

        <section>
          <h3 className="text-sm font-semibold text-ink">Inscritos</h3>
          {s.participants.length === 0 ? (
            <p className="mt-2 text-sm text-ink-2">Todavía no hay nadie inscrito.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {s.participants.map((p) => {
                const st = p.arrived && (p.status === "SCHEDULED" || p.status === "CONFIRMED") ? { label: "Llegó", tone: "bg-sky-100 text-sky-900" } : STATUS[p.status] ?? { label: p.status, tone: "bg-slate-100" };
                return (
                  <li key={p.appointmentId} className="flex items-center gap-2 px-3 py-2">
                    <button type="button" onClick={() => onOpenAppointment(p.appointmentId)} className="min-w-0 flex-1 truncate text-left text-sm font-medium text-ink hover:underline" title="Abrir su cita: confirmar, llegada, cobro o atención">
                      {p.patientName}
                    </button>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                    {p.paymentStatus === "PAID" ? <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Pagado</span> : null}
                    {canEdit && (p.status === "SCHEDULED" || p.status === "CONFIRMED") ? (
                      <button
                        type="button"
                        aria-label={`Quitar a ${p.patientName}`}
                        title="Quitar de la sesión"
                        disabled={busy !== null}
                        onClick={() => void run(`rm-${p.appointmentId}`, () => send(`/api/group-sessions/${s.id}/participants?appointmentId=${p.appointmentId}`, "DELETE"), `${p.patientName} salió de la sesión.`)}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-50"
                      >
                        <UserMinus className="h-4 w-4" aria-hidden />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-1 text-xs text-ink-3">Toca un nombre para abrir su cita (confirmar, llegada, cobro o atención).</p>
        </section>

        {canEdit && !past && s.seatsLeft > 0 ? (
          <section className="flex flex-col gap-2">
            <Field label="Inscribir paciente">
              <Input value={finder.query} onChange={(e) => finder.search(e.target.value)} placeholder="Nombre o RUT" autoComplete="off" />
            </Field>
            {finder.hits ? (
              <ul className="overflow-hidden rounded-lg border border-line bg-white">
                {finder.hits.length === 0 ? <li className="px-3 py-2 text-sm text-ink-2">Sin resultados.</li> : null}
                {finder.hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" disabled={busy !== null} onClick={() => void add(h)} className="flex min-h-[44px] w-full items-center gap-3 px-3 text-left text-sm hover:bg-surface-2 disabled:opacity-60">
                      <UserPlus className="h-4 w-4 text-ink-3" aria-hidden />
                      <span className="min-w-0 flex-1 truncate font-medium">{h.firstName} {h.lastName}</span>
                      <span className="text-xs text-ink-3">{h.run}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {canEdit && !past ? (
          editing ? (
            <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2 p-3">
              <Field label="Nombre">
                <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={120} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Día">
                  <DateField value={edit.date} onChange={(v) => v && setEdit({ ...edit, date: v })} allowClear={false} />
                </Field>
                <Field label="Hora">
                  <Select value={edit.minutes} onChange={(v) => setEdit({ ...edit, minutes: v })} options={times} />
                </Field>
                <Field label="Duración">
                  <Select value={edit.duration} onChange={(v) => setEdit({ ...edit, duration: v })} options={DURATIONS.map((d) => ({ value: String(d), label: `${d} min` }))} />
                </Field>
                <Field label="Cupo">
                  <Input type="number" min={Math.max(2, taken)} max={50} value={edit.capacity} onChange={(e) => setEdit({ ...edit, capacity: e.target.value })} />
                </Field>
              </div>
              <Field label="Box">
                <Select value={edit.boxId} onChange={(v) => setEdit({ ...edit, boxId: v })} options={ctx.boxes.map((b) => ({ value: b.id, label: b.name }))} />
              </Field>
              <div className="flex gap-2">
                <Button onClick={() => void saveEdit()} loading={busy === "edit"}>Guardar</Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>Volver</Button>
              </div>
            </section>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={CalendarClock} onClick={() => setEditing(true)}>Cambiar hora o cupo</Button>
              <Button variant="ghost" icon={CalendarX2} loading={busy === "cancel"} onClick={() => void cancelSession()}>Cancelar sesión</Button>
            </div>
          )
        ) : null}
      </div>
    </SidePanel>
  );
}

export function GroupSessionForm({
  open,
  ctx,
  defaultDate,
  onClose,
  onCreated,
}: {
  open: boolean;
  ctx: AgendaContext;
  defaultDate: string;
  onClose: () => void;
  onCreated: (id: string, day: string) => void;
}) {
  const [f, setF] = useState({ title: "", doctorId: "", boxId: "", date: defaultDate, minutes: "", duration: "60", capacity: "6", notes: "", online: false });
  const times = useMemo(() => timeOptions(ctx, f.date), [ctx, f.date]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setF((x) => ({ ...x, date: defaultDate, doctorId: x.doctorId || ctx.doctors[0]?.id || "", boxId: x.boxId || ctx.boxes[0]?.id || "", minutes: x.minutes || times[0]?.value || "" }));
  }, [open, defaultDate, ctx, times]);

  const save = async () => {
    if (!f.title.trim()) return setError("Ponle un nombre (por ejemplo, «Pilates nivel 1»).");
    if (!f.doctorId || !f.boxId || !f.date || !f.minutes) return setError("Completa profesional, box, día y hora.");
    setSaving(true);
    setError(null);
    try {
      const start = Number(f.minutes);
      const j = await send("/api/group-sessions", "POST", {
        title: f.title.trim(),
        doctorId: f.doctorId,
        boxId: f.boxId,
        startAt: toInstant(f.date, start).toISOString(),
        endAt: toInstant(f.date, start + Number(f.duration)).toISOString(),
        capacity: Number(f.capacity),
        notes: f.notes.trim() || null,
        onlineBooking: f.online,
      });
      setF((x) => ({ ...x, title: "", notes: "" }));
      onCreated(j.id, f.date);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la sesión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Nueva sesión grupal"
      description="Un solo bloque en la agenda con cupo para varios pacientes. Cada inscrito tiene su cita, su recordatorio y su cobro."
      footer={
        <div className="flex gap-2">
          <Button onClick={() => void save()} loading={saving}>Crear sesión</Button>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Nombre">
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} placeholder="Ej.: Pilates nivel 1" />
        </Field>
        <Field label="Profesional">
          <Select value={f.doctorId} onChange={(v) => setF({ ...f, doctorId: v })} options={ctx.doctors.map((d) => ({ value: d.id, label: d.name }))} />
        </Field>
        <Field label="Box o sala">
          <Select value={f.boxId} onChange={(v) => setF({ ...f, boxId: v })} options={ctx.boxes.map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Día">
            <DateField value={f.date} onChange={(v) => v && setF({ ...f, date: v })} allowClear={false} />
          </Field>
          <Field label="Hora">
            <Select value={f.minutes} onChange={(v) => setF({ ...f, minutes: v })} options={times} />
          </Field>
          <Field label="Duración">
            <Select value={f.duration} onChange={(v) => setF({ ...f, duration: v })} options={DURATIONS.map((d) => ({ value: String(d), label: `${d} min` }))} />
          </Field>
          <Field label="Cupo">
            <Input type="number" min={2} max={50} value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} />
          </Field>
        </div>
        <Field label="Nota" optional>
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} maxLength={500} />
        </Field>
        <label className="flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={f.online} onChange={(e) => setF({ ...f, online: e.target.checked })} />
          <span>
            Ofrecer los cupos en la reserva online
            <span className="block text-xs text-ink-2">Aparece en tu página de reservas mientras tenga cupos.</span>
          </span>
        </label>
        {error ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

/** PS03: group_sessions depende del plan de la sede. */
export default function GroupSessionPanel(props: ComponentProps<typeof GroupSessionPanelInner>) {
  return (
    <PlanGate feature="group_sessions">
      <GroupSessionPanelInner {...props} />
    </PlanGate>
  );
}

"use client";

import { useEffect, useState } from "react";
import { CalendarClock, ExternalLink, RotateCcw, Search, Trash2, X, Zap } from "lucide-react";
import { Avatar, Badge, Button, Field, Input, List, ListRow, Select, SidePanel, Textarea, useConfirm, useToast } from "@/presentation/ui";
import { TASK_TYPES, ruleMeta, type TaskTypeKey } from "@/lib/tasks/catalog";
import { chileDay } from "@/lib/tasks/dates";
import { ROLE_LABEL, api, timeOf, type Task, type TeamMember } from "./shared";

type Hit = { id: string; firstName: string; lastName: string; run: string };

/** Valor del selector "Asignar a": "" (equipo), "role:SECRETARY" o "user:<id>". */
const assigneeValue = (t: Pick<Task, "assignedToUserId" | "assignedRole"> | null) =>
  t?.assignedToUserId ? `user:${t.assignedToUserId}` : t?.assignedRole ? `role:${t.assignedRole}` : "";

function assigneeFromValue(v: string) {
  if (v.startsWith("user:")) return { assignedToUserId: v.slice(5), assignedRole: null };
  if (v.startsWith("role:")) return { assignedToUserId: null, assignedRole: v.slice(5) };
  return { assignedToUserId: null, assignedRole: null };
}

/**
 * Panel de una tarea: ver, editar, reprogramar, asignar, completar o borrar. Con `task = null` crea una nueva.
 * Las automáticas no cambian de título ni se borran: se cierran solas al resolverse.
 */
export default function TaskPanel({
  open,
  task,
  team,
  canLinkPatients,
  onClose,
  onSaved,
}: {
  open: boolean;
  task: Task | null;
  team: TeamMember[];
  canLinkPatients: boolean;
  onClose: () => void;
  onSaved: (message: string, undo?: () => Promise<void>) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const creating = !task;
  const auto = task?.origin === "AUTOMATIC";
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [type, setType] = useState<TaskTypeKey>("OTHER");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [assignee, setAssignee] = useState("");
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? "");
    setNotes(task?.notes ?? "");
    setType((task?.type as TaskTypeKey) ?? "OTHER");
    setDate(task?.dueAt ? chileDay(task.dueAt) : "");
    setTime(task?.dueAt && task.dueHasTime ? timeOf(task.dueAt) : "");
    setAssignee(assigneeValue(task));
    setPatient(task?.patient ?? null);
    setQ("");
    setHits(null);
    setError(null);
  }, [open, task]);

  useEffect(() => {
    if (!creating || q.trim().length < 2) {
      setHits(null);
      return;
    }
    const t = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=5`).catch(() => null);
      const json = await res?.json().catch(() => null);
      setHits(json?.ok ? json.items : []);
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, creating]);

  const save = async () => {
    if (!title.trim()) return setError("Escribe qué hay que hacer.");
    if (time && !date) return setError("Si pones hora, elige también el día.");
    setSaving(true);
    setError(null);
    try {
      const body = { title: title.trim(), notes: notes.trim() || null, type, dueDate: date || null, dueTime: time || null, ...assigneeFromValue(assignee) };
      if (creating) {
        await api("/api/tareas", { method: "POST", json: { ...body, patientId: patient?.id ?? null } });
        onSaved("Tarea creada.");
      } else {
        const payload: Record<string, unknown> = { ...body };
        if (auto) delete payload.title;
        await api(`/api/tareas/${task!.id}`, { method: "PATCH", json: payload });
        onSaved("Cambios guardados.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async () => {
    if (!task) return;
    const next = task.status === "DONE" ? "OPEN" : "DONE";
    try {
      await api(`/api/tareas/${task.id}`, { method: "PATCH", json: { status: next } });
      onSaved(next === "DONE" ? "Tarea hecha." : "Tarea abierta de nuevo.", async () => {
        await api(`/api/tareas/${task.id}`, { method: "PATCH", json: { status: next === "DONE" ? "OPEN" : "DONE" } });
      });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    }
  };

  const remove = async () => {
    if (!task) return;
    const ok = await confirm({ title: "¿Borrar esta tarea?", message: `"${task.title}" se borra para todo el equipo.`, confirmLabel: "Borrar", tone: "danger" });
    if (!ok) return;
    try {
      await api(`/api/tareas/${task.id}`, { method: "DELETE" });
      onSaved("Tarea borrada.");
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo borrar." });
    }
  };

  const typeOptions = (Object.keys(TASK_TYPES) as TaskTypeKey[]).map((k) => ({ value: k, label: TASK_TYPES[k].label }));
  const assigneeOptions = [
    { value: "", label: "Todo el equipo" },
    ...Object.entries(ROLE_LABEL).map(([k, v]) => ({ value: `role:${k}`, label: `Rol: ${v}` })),
    ...team.map((m) => ({ value: `user:${m.id}`, label: m.name })),
  ];
  const rule = task?.ruleKey ? ruleMeta(task.ruleKey) : null;

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={creating ? "Nueva tarea" : auto ? "Tarea automática" : "Tarea"}
      description={task ? `${task.createdByName ? `Creada por ${task.createdByName}` : "Creada por Zensya"}${task.status === "DONE" ? " · hecha" : ""}` : "Escribe qué hay que hacer, cuándo y para quién."}
      footer={
        <>
          {task?.canDelete ? <Button variant="ghost" icon={Trash2} onClick={() => void remove()}>Borrar</Button> : null}
          {task ? (
            <Button variant="secondary" icon={task.status === "DONE" ? RotateCcw : undefined} onClick={() => void toggleDone()}>
              {task.status === "DONE" ? "Abrir de nuevo" : "Marcar como hecha"}
            </Button>
          ) : null}
          <Button loading={saving} onClick={() => void save()}>{creating ? "Crear tarea" : "Guardar"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {auto && rule ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-accent-soft px-3.5 py-2.5 text-sm text-ink">
            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
            <p><strong>{rule.label}.</strong> {rule.description}</p>
          </div>
        ) : null}
        <Field label="Qué hay que hacer" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={auto} autoFocus={creating} placeholder="Llamar a Juan Pérez para confirmar" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo">
            <Select value={type} onChange={(v) => setType(v as TaskTypeKey)} options={typeOptions} ariaLabel="Tipo de tarea" />
          </Field>
          <Field label="Para quién">
            <Select value={assignee} onChange={setAssignee} options={assigneeOptions} ariaLabel="Asignar a" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Día" optional>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} icon={CalendarClock} />
          </Field>
          <Field label="Hora" optional>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} step={900} />
          </Field>
        </div>

        {creating && canLinkPatients ? (
          <Field label="Paciente" optional hint="Solo se guarda el nombre corto en la tarea.">
            {patient ? (
              <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2">
                <Avatar name={patient.name} size={28} />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{patient.name}</span>
                <Button size="sm" variant="ghost" icon={X} onClick={() => setPatient(null)}>Quitar</Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o RUT" aria-label="Buscar paciente" />
                {hits && hits.length ? (
                  <List>
                    {hits.map((h, i) => (
                      <ListRow key={h.id} index={i} onClick={() => setPatient({ id: h.id, name: `${h.firstName} ${h.lastName}` })} title={`${h.firstName} ${h.lastName}`} meta={`RUT ${h.run}`} />
                    ))}
                  </List>
                ) : hits ? <p className="text-sm text-ink-2">Sin resultados.</p> : null}
              </div>
            )}
          </Field>
        ) : null}

        {task && (task.patient || task.lead || task.appointment) ? (
          <div className="flex flex-wrap gap-2">
            {task.patient ? (
              <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => window.location.assign(`/pacientes/${task.patient!.id}`)}>Paciente · {task.patient.name}</Button>
            ) : null}
            {task.appointment ? (
              <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => window.location.assign(`/agenda?cita=${task.appointment!.id}`)}>Abrir la cita</Button>
            ) : null}
            {task.lead ? (
              <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => window.location.assign("/interesados")}>Interesado · {task.lead.name}</Button>
            ) : null}
          </div>
        ) : null}

        <Field label="Notas" optional>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Detalles para quien la haga. Sin datos clínicos." />
        </Field>

        {task?.status === "DONE" && task.closedReason ? (
          <Badge tone="success">{task.closedReason === "resuelto" ? "Se cerró sola: lo pendiente se resolvió" : task.closedReason === "enviado" ? "Se cerró sola: se envió a todos" : "Cerrada"}</Badge>
        ) : null}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Repeat, RotateCcw, Search, Trash2, X, Zap } from "lucide-react";
import { Avatar, Badge, Button, Field, Input, List, ListRow, Select, DraftNotice, SidePanel, Textarea, useConfirm, useDraft, useToast } from "@/presentation/ui";
import { TASK_TYPES, ruleMeta, type TaskTypeKey } from "@/lib/tasks/catalog";
import { chileDay } from "@/lib/tasks/dates";
import { ROLE_LABEL, api, timeOf, type Task, type TeamMember } from "./shared";
import TaskExtras, { formatMinutes } from "./TaskExtras";

type Hit = { id: string; firstName: string; lastName: string; run: string };
type Priority = "LOW" | "NORMAL" | "HIGH";
type Recurrence = "" | "DAILY" | "WEEKDAYS" | "WEEKLY" | "MONTHLY";

const RECURRENCE_OPTIONS: Array<{ value: Recurrence; label: string }> = [
  { value: "", label: "No se repite" },
  { value: "DAILY", label: "Cada día" },
  { value: "WEEKDAYS", label: "Días hábiles (lun a vie)" },
  { value: "WEEKLY", label: "Cada semana" },
  { value: "MONTHLY", label: "Cada mes" },
];

const PRIORITY_OPTIONS: Array<{ value: Priority; label: string }> = [
  { value: "HIGH", label: "Alta" },
  { value: "NORMAL", label: "Normal" },
  { value: "LOW", label: "Baja" },
];

const ESTIMATES = [15, 30, 45, 60, 90, 120, 180, 240];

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
 * CRM fase 1: prioridad, repetición, etiquetas, colaboradores, dependencia, estimación y, en una tarea
 * existente, pasos, cronómetro, revisión y comentarios (TaskExtras).
 */
export default function TaskPanel({
  open,
  task,
  team,
  canLinkPatients,
  tasks = [],
  defaults,
  onClose,
  onSaved,
  onChanged,
}: {
  open: boolean;
  task: Task | null;
  team: TeamMember[];
  canLinkPatients: boolean;
  /** Tareas abiertas para elegir "depende de". */
  tasks?: Task[];
  /** Valores con que nace una tarea nueva (p. ej. desde Seguimiento: tipo Llamada). */
  defaults?: { type?: TaskTypeKey; tags?: string[]; title?: string; date?: string; time?: string };
  onClose: () => void;
  onSaved: (message: string, undo?: () => Promise<void>) => void;
  /** Algo cambió sin cerrar el panel (pasos, cronómetro, revisión, comentarios). */
  onChanged?: (task?: Task) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [current, setCurrent] = useState<Task | null>(task);
  const creating = !task;
  const auto = task?.origin === "AUTOMATIC";
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  // Escribir @ en las notas ofrece a las personas del equipo; al elegir una, también queda como colaboradora.
  const mentionQuery = useMemo(() => {
    const m = /@([^\s@]*)$/.exec(notes);
    return m ? m[1].toLowerCase() : null;
  }, [notes]);
  const [type, setType] = useState<TaskTypeKey>("OTHER");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [assignee, setAssignee] = useState("");
  const [priority, setPriority] = useState<Priority>("NORMAL");
  const [recurrence, setRecurrence] = useState<Recurrence>("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagText, setTagText] = useState("");
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [dependsOn, setDependsOn] = useState("");
  const [estimate, setEstimate] = useState("");
  const [steps, setSteps] = useState("");
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = useDraft(
    open ? `tarea:${task?.id ?? "nueva"}` : null,
    { title, notes, type, date, time, assignee, priority, recurrence, tags, collaborators, dependsOn, estimate, steps, patient },
    (v) => {
      setTitle(v.title);
      setNotes(v.notes);
      setType(v.type);
      setDate(v.date);
      setTime(v.time);
      setAssignee(v.assignee);
      setPriority(v.priority);
      setRecurrence(v.recurrence);
      setTags(v.tags);
      setCollaborators(v.collaborators);
      setDependsOn(v.dependsOn);
      setEstimate(v.estimate);
      setSteps(v.steps);
      setPatient(v.patient);
    },
  );
  const close = () => {
    draft.clear();
    onClose();
  };
  const saved: typeof onSaved = (message, undo) => {
    draft.clear();
    onSaved(message, undo);
  };

  // Al abrir (u otra tarea) se cargan los campos; los cambios al tiro (cronómetro...) no los pisan.
  useEffect(() => {
    if (!open) return;
    setCurrent(task);
    draft.load({
      title: task?.title ?? defaults?.title ?? "",
      notes: task?.notes ?? "",
      type: (task?.type as TaskTypeKey) ?? defaults?.type ?? "OTHER",
      date: task?.dueAt ? chileDay(task.dueAt) : defaults?.date ?? "",
      time: task?.dueAt && task.dueHasTime ? timeOf(task.dueAt) : defaults?.time ?? "",
      assignee: assigneeValue(task),
      priority: task?.priority ?? "NORMAL",
      recurrence: (task?.recurrence ?? "") as Recurrence,
      tags: task?.tags ?? defaults?.tags ?? [],
      collaborators: task?.collaboratorIds ?? [],
      dependsOn: task?.dependsOn?.id ?? "",
      estimate: task?.estimatedMinutes ? String(task.estimatedMinutes) : "",
      steps: "",
      patient: task?.patient ?? null,
    });
    setTagText("");
    setQ("");
    setHits(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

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

  const addTag = () => {
    const t = tagText.trim().replace(/\s+/g, " ").slice(0, 40);
    if (t && !tags.includes(t) && tags.length < 10) setTags([...tags, t]);
    setTagText("");
  };

  const save = async () => {
    if (!title.trim()) return setError("Escribe qué hay que hacer.");
    if (time && !date) return setError("Si pones hora, elige también el día.");
    if (recurrence && !date) return setError("Para que se repita, elige el primer día.");
    setSaving(true);
    setError(null);
    try {
      const body = {
        title: title.trim(),
        notes: notes.trim() || null,
        type,
        dueDate: date || null,
        dueTime: time || null,
        ...assigneeFromValue(assignee),
        priority,
        recurrence: recurrence || null,
        tags,
        collaboratorIds: collaborators,
        dependsOnId: dependsOn || null,
        estimatedMinutes: estimate ? Number(estimate) : null,
      };
      if (creating) {
        const subtasks = steps.split("\n").map((s) => s.trim()).filter(Boolean);
        await api("/api/tareas", { method: "POST", json: { ...body, patientId: patient?.id ?? null, subtasks } });
        saved("Tarea creada.");
      } else {
        const payload: Record<string, unknown> = { ...body };
        if (auto) delete payload.title;
        await api(`/api/tareas/${task!.id}`, { method: "PATCH", json: payload });
        saved("Cambios guardados.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async () => {
    if (!current) return;
    const next = current.status === "DONE" ? "OPEN" : "DONE";
    try {
      await api(`/api/tareas/${current.id}`, { method: "PATCH", json: { status: next } });
      saved(next === "DONE" ? (current.recurrence ? "Tarea hecha. La siguiente ya quedó agendada." : "Tarea hecha.") : "Tarea abierta de nuevo.", async () => {
        await api(`/api/tareas/${current.id}`, { method: "PATCH", json: { status: next === "DONE" ? "OPEN" : "DONE" } });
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
      saved("Tarea borrada.");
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
  const dependencyOptions = [
    { value: "", label: "No depende de otra" },
    ...tasks.filter((t) => t.status === "OPEN" && t.id !== task?.id && !t.isBatch).slice(0, 80).map((t) => ({ value: t.id, label: t.title.slice(0, 70) })),
  ];
  // Si depende de una tarea que no está en la lista (hecha o de otra vista), igual se muestra.
  if (current?.dependsOn && !dependencyOptions.some((o) => o.value === current.dependsOn!.id)) dependencyOptions.push({ value: current.dependsOn.id, label: current.dependsOn.title });
  const estimateOptions = [{ value: "", label: "Sin estimar" }, ...ESTIMATES.map((m) => ({ value: String(m), label: formatMinutes(m) }))];
  const rule = task?.ruleKey ? ruleMeta(task.ruleKey) : null;
  const blocked = current?.dependsOn && !current.dependsOn.done;

  return (
    <SidePanel
      open={open}
      onClose={close}
      width={540}
      title={creating ? "Nueva tarea" : auto ? "Tarea automática" : "Tarea"}
      description={current ? `${current.createdByName ? `Creada por ${current.createdByName}` : "Creada por Zensya"}${current.status === "DONE" ? " · hecha" : current.reviewRequestedAt ? " · en revisión" : ""}` : "Escribe qué hay que hacer, cuándo y para quién."}
      footer={
        <>
          {task?.canDelete ? <Button variant="ghost" icon={Trash2} onClick={() => void remove()}>Borrar</Button> : null}
          {current ? (
            <Button variant="secondary" icon={current.status === "DONE" ? RotateCcw : undefined} onClick={() => void toggleDone()} disabled={Boolean(blocked) && current.status === "OPEN"}>
              {current.status === "DONE" ? "Abrir de nuevo" : current.reviewRequestedAt ? "Aprobar y cerrar" : "Marcar como hecha"}
            </Button>
          ) : null}
          <Button loading={saving} onClick={() => void save()}>{creating ? "Crear tarea" : "Guardar"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <DraftNotice show={draft.restored} onDiscard={draft.discard} />
        {auto && rule ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-accent-soft px-3.5 py-2.5 text-sm text-ink">
            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
            <p><strong>{rule.label}.</strong> {rule.description}</p>
          </div>
        ) : null}
        {blocked ? (
          <p className="rounded-xl border border-[#e8a020]/40 bg-[#fdf3e1] px-3.5 py-2.5 text-sm text-[#a14806]">
            Depende de «{current!.dependsOn!.title}»: se podrá cerrar cuando esa esté hecha.
          </p>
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
            <DateField value={date} onChange={setDate} />
          </Field>
          <Field label="Hora" optional>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} step={900} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prioridad">
            <Select value={priority} onChange={(v) => setPriority(v as Priority)} options={PRIORITY_OPTIONS} ariaLabel="Prioridad" />
          </Field>
          <Field label="Repetir" hint={recurrence ? "Al cerrarla, se crea la siguiente." : undefined}>
            <Select value={recurrence} onChange={(v) => setRecurrence(v as Recurrence)} options={RECURRENCE_OPTIONS} ariaLabel="Repetir" />
          </Field>
        </div>

        {creating && canLinkPatients ? (
          <Field label="Paciente" optional hint="Solo se guarda el nombre corto en la tarea.">
            {patient ? (
              <div className="flex items-center gap-3 zs-glass-inner rounded-[16px] px-3 py-2">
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
              <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => window.location.assign(`/crm/interesados?lead=${encodeURIComponent(task.lead!.id)}`)}>Interesado · {task.lead.name}</Button>
            ) : null}
          </div>
        ) : null}

        <Field label="Notas" optional>
          <div className="flex flex-col">
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Detalles para quien la haga. Escribe @ para avisar a alguien. Sin datos clínicos." />
          {mentionQuery !== null ? (
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Personas para mencionar">
              {team
                .filter((m) => m.name.toLowerCase().includes(mentionQuery) && `user:${m.id}` !== assignee)
                .slice(0, 8)
                .map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setNotes(notes.replace(/@([^\s@]*)$/, `@${m.name} `));
                      if (!collaborators.includes(m.id)) setCollaborators([...collaborators, m.id]);
                    }}
                    className="h-8 rounded-full border border-accent/40 bg-accent-mist px-3 text-[13px] font-semibold text-accent-strong transition hover:bg-accent hover:text-white"
                  >
                    @{m.name}
                  </button>
                ))}
            </div>
          ) : null}
          </div>
        </Field>

        {creating ? (
          <Field label="Pasos" optional hint="Uno por línea: quedan como subtareas para ir marcando.">
            <Textarea rows={3} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={"Revisar la ficha\nLlamar\nDejar nota"} />
          </Field>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Etiquetas" optional>
            <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[16px] border border-line bg-surface px-2.5 py-1.5">
              {tags.map((t) => (
                <span key={t} className="zs-pop-item inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-2">
                  {t}
                  <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} aria-label={`Quitar ${t}`} className="text-ink-3 hover:text-ink">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                value={tagText}
                onChange={(e) => setTagText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTag();
                  }
                }}
                onBlur={addTag}
                maxLength={40}
                placeholder={tags.length ? "" : "Escribe y Enter"}
                aria-label="Nueva etiqueta"
                className="min-w-[80px] flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
              />
            </div>
          </Field>
          <Field label="Tiempo estimado" optional>
            <Select value={estimate} onChange={setEstimate} options={estimateOptions} ariaLabel="Tiempo estimado" />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Colaboradores" optional hint="También la ven como suya.">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Elegir colaboradores">
              {team
                .filter((m) => `user:${m.id}` !== assignee)
                .map((m) => {
                  const on = collaborators.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCollaborators(on ? collaborators.filter((x) => x !== m.id) : [...collaborators, m.id])}
                      className={`h-8 rounded-full border px-3 text-[13px] font-semibold transition ${on ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink-2 hover:border-accent hover:text-accent-strong"}`}
                    >
                      {on ? "✓ " : ""}{m.name}
                    </button>
                  );
                })}
            </div>
          </Field>
          <Field label="Depende de" optional hint="No se podrá cerrar antes.">
            <Select value={dependsOn} onChange={setDependsOn} options={dependencyOptions} ariaLabel="Depende de" />
          </Field>
        </div>

        {current && !creating ? (
          <div className="border-t border-line pt-4">
            <TaskExtras
              task={current}
              team={team}
              onChanged={(t) => {
                if (t) setCurrent(t);
                onChanged?.(t);
              }}
            />
          </div>
        ) : null}

        {current?.recurrence ? (
          <p className="flex items-center gap-1.5 text-xs text-ink-2">
            <Repeat className="h-3.5 w-3.5" /> {RECURRENCE_OPTIONS.find((o) => o.value === current.recurrence)?.label}: al cerrarla nace la siguiente.
          </p>
        ) : null}
        {current?.status === "DONE" && current.closedReason ? (
          <Badge tone="success">{current.closedReason === "resuelto" ? "Se cerró sola: lo pendiente se resolvió" : current.closedReason === "enviado" ? "Se cerró sola: se envió a todos" : "Cerrada"}</Badge>
        ) : null}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

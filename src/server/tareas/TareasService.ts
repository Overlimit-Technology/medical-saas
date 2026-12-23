import type { Prisma, TaskType, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { hasPermission } from "@/lib/permissions";
import { RULES, ruleMeta, shortName, type RuleKey } from "@/lib/tasks/catalog";
import { canSeeTask, isMine, type TaskViewer } from "@/lib/tasks/visibility";
import { parseTask } from "@/lib/tasks/parse";
import { dueGroup } from "@/lib/tasks/dates";
import { AuditService } from "@/server/audit/AuditService";
import { sendEmail } from "@/server/notifications/email";
import { enabledRules, syncTaskRules } from "./rules";

/**
 * Módulo de Tareas (sesión 7). Todo pasa por aquí: lista con visibilidad por permisos y sede,
 * tareas manuales, tareas por lote con envío y configuración de reglas. Cada cambio queda en AuditLog
 * (solo ids, nunca contenido clínico ni correos).
 */

export type TaskSession = TaskViewer & { clinicId: string };

const isAdmin = (s: TaskSession) => s.role === "ADMIN" || s.isSuperAdmin === true;
const personName = (u: { email: string; profile: { firstName: string; lastName: string } | null } | null) =>
  u ? (u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : u.email) : null;

const audit = (event: string, s: TaskSession, detail: string) =>
  AuditService.log(event, s.userId, `clinic=${s.clinicId} ${detail}`).catch((e) => console.error("[audit]", e));

const include = {
  patient: { select: { id: true, firstName: true, lastName: true } },
  lead: { select: { id: true, name: true } },
  appointment: { select: { id: true, startAt: true } },
  assignedTo: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
  createdBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
  items: { select: { status: true } },
  // CRM fase 1 (Seguimiento): dependencia, tiempo registrado y cuántos comentarios tiene.
  dependsOn: { select: { id: true, title: true, status: true } },
  timeEntries: { select: { userId: true, startedAt: true, endedAt: true, minutes: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

type TaskRow = Prisma.TaskGetPayload<{ include: typeof include }>;

const asStrings = (v: Prisma.JsonValue | null | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Minutos registrados con el cronómetro (el que sigue corriendo cuenta hasta ahora). */
function trackedMinutes(entries: TaskRow["timeEntries"], now = new Date()) {
  return entries.reduce((sum, e) => sum + (e.minutes ?? Math.max(0, Math.round(((e.endedAt ?? now).getTime() - e.startedAt.getTime()) / 60000))), 0);
}

function serialize(t: TaskRow, s: TaskSession) {
  const total = t.items.length;
  const done = t.items.filter((i) => i.status !== "PENDING").length;
  const collaboratorIds = asStrings(t.collaboratorIds);
  const running = t.timeEntries.find((e) => e.userId === s.userId && !e.endedAt);
  return {
    id: t.id,
    title: t.title,
    notes: t.notes,
    type: t.type,
    status: t.status,
    priority: (t.priority === "HIGH" || t.priority === "LOW" ? t.priority : "NORMAL") as "LOW" | "NORMAL" | "HIGH",
    origin: t.origin,
    ruleKey: t.ruleKey,
    // OP01: las tareas de una automatización de citas llevan ruleKey «AUTO:<id>».
    ruleLabel: t.ruleKey ? ruleMeta(t.ruleKey)?.label ?? (t.ruleKey.startsWith("AUTO:") ? "Automatización de citas" : null) : null,
    dueAt: t.dueAt?.toISOString() ?? null,
    dueHasTime: t.dueHasTime,
    assignedToUserId: t.assignedToUserId,
    assignedToName: personName(t.assignedTo),
    assignedRole: t.assignedRole,
    createdByName: personName(t.createdBy),
    completedAt: t.completedAt?.toISOString() ?? null,
    closedReason: t.closedReason,
    isBatch: t.isBatch,
    batchAction: t.batchAction,
    progress: t.isBatch ? { done, total } : null,
    // Subtareas: los ítems de una tarea que no es por lote.
    subtasks: !t.isBatch && total > 0 ? { done, total } : null,
    tags: asStrings(t.tags),
    estimatedMinutes: t.estimatedMinutes,
    trackedMinutes: trackedMinutes(t.timeEntries),
    timerStartedAt: running?.startedAt.toISOString() ?? null,
    recurrence: (t.recurrence ?? null) as Recurrence | null,
    collaboratorIds,
    reviewRequestedAt: t.reviewRequestedAt?.toISOString() ?? null,
    dependsOn: t.dependsOn ? { id: t.dependsOn.id, title: t.dependsOn.title, done: t.dependsOn.status !== "OPEN" } : null,
    commentCount: t._count.comments,
    // Solo nombre corto y id: lo mínimo para identificar (D-98).
    patient: t.patient ? { id: t.patient.id, name: shortName(t.patient) } : null,
    lead: t.lead ? { id: t.lead.id, name: t.lead.name?.trim() || "Interesado" } : null,
    appointment: t.appointment ? { id: t.appointment.id, startAt: t.appointment.startAt.toISOString() } : null,
    mine: isMine(s, t) || collaboratorIds.includes(s.userId),
    canDelete: t.origin === "MANUAL" && (t.createdById === s.userId || isAdmin(s)),
  };
}

export type TaskDTO = ReturnType<typeof serialize>;

export type Recurrence = "DAILY" | "WEEKDAYS" | "WEEKLY" | "MONTHLY";
export const RECURRENCES: Recurrence[] = ["DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"];

const chileClock = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });

function shiftDay(day: string, days: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Próximo día de una tarea que se repite, a partir de su día (o de hoy si no tenía). */
export function nextOccurrence(day: string, recurrence: Recurrence) {
  if (recurrence === "DAILY") return shiftDay(day, 1);
  if (recurrence === "WEEKLY") return shiftDay(day, 7);
  if (recurrence === "WEEKDAYS") {
    let next = shiftDay(day, 1);
    while ([0, 6].includes(new Date(`${next}T12:00:00Z`).getUTCDay())) next = shiftDay(next, 1);
    return next;
  }
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-${String(Math.min(d, m === 12 ? 31 : last)).padStart(2, "0")}`;
}

/** Plantillas que trae Zensya (se aplican igual que las de la sede). */
export const BUILTIN_TEMPLATES: Array<{ key: string; name: string; description: string; items: TemplateItem[] }> = [
  {
    key: "interesado-nuevo",
    name: "Interesado nuevo",
    description: "Responder hoy, llamar a los 2 días, propuesta a los 5 y seguimiento a los 10.",
    items: [
      { title: "Responder el primer mensaje", type: "MESSAGE", offsetDays: 0, priority: "HIGH" },
      { title: "Llamar para conocer qué busca", type: "CALL", offsetDays: 2, priority: "NORMAL" },
      { title: "Enviar propuesta o presupuesto", type: "MESSAGE", offsetDays: 5, priority: "NORMAL" },
      { title: "Seguimiento de la propuesta", type: "FOLLOW_UP", offsetDays: 10, priority: "NORMAL" },
    ],
  },
  {
    key: "post-evaluacion",
    name: "Después de la evaluación",
    description: "Llamar al día siguiente, escribir a la semana y ofrecer control al mes.",
    items: [
      { title: "Llamar para saber cómo sigue", type: "CALL", offsetDays: 1, priority: "NORMAL" },
      { title: "Escribir para resolver dudas", type: "MESSAGE", offsetDays: 7, priority: "NORMAL" },
      { title: "Ofrecer hora de control", type: "FOLLOW_UP", offsetDays: 30, priority: "NORMAL" },
    ],
  },
  {
    key: "reactivar",
    name: "Reactivar a un paciente inactivo",
    description: "Mensaje hoy y llamada a los 3 días si no respondió.",
    items: [
      { title: "Escribir para invitarlo a volver", type: "MESSAGE", offsetDays: 0, priority: "NORMAL" },
      { title: "Llamar si no respondió", type: "CALL", offsetDays: 3, priority: "NORMAL" },
    ],
  },
];

export type TemplateItem = { title: string; type: TaskType; offsetDays: number; priority: "LOW" | "NORMAL" | "HIGH" };

/** Momento de vencimiento: con hora, esa hora de Chile; sin hora, mediodía (cae en el día correcto). */
export function dueFrom(date: string | null | undefined, time: string | null | undefined) {
  if (!date) return { dueAt: null, dueHasTime: false };
  return { dueAt: chileLocalToDate(date, time || "12:00"), dueHasTime: Boolean(time) };
}

async function findVisible(s: TaskSession, id: string) {
  const t = await prisma.task.findFirst({ where: { id, clinicId: s.clinicId }, include });
  if (!t || !canSeeTask(s, t)) throw new Error("Tarea no encontrada.");
  return t;
}

export class TareasService {
  static async list(s: TaskSession, opts: { refresh?: boolean } = {}) {
    await syncTaskRules(s.clinicId, { minIntervalMs: opts.refresh ? 3000 : undefined });
    const since = new Date(Date.now() - 14 * 86400000);
    const [clinic, open, closed, members] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: s.clinicId }, select: { openingTime: true, closingTime: true } }),
      prisma.task.findMany({ where: { clinicId: s.clinicId, status: "OPEN" }, include, orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }], take: 500 }),
      prisma.task.findMany({
        where: { clinicId: s.clinicId, status: "DONE", completedAt: { gte: since } },
        include,
        orderBy: { completedAt: "desc" },
        take: 200,
      }),
      prisma.clinicMembership.findMany({
        where: { clinicId: s.clinicId, status: "ACTIVE", user: { status: "ACTIVE" } },
        select: { user: { select: { id: true, role: true, email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);
    const tasks = [...open, ...closed].filter((t) => canSeeTask(s, t)).map((t) => serialize(t, s));
    return {
      tasks,
      // Para entender «a las 8»: el horario de la clínica.
      hours: { open: clinic?.openingTime ?? "08:00", close: clinic?.closingTime ?? "20:00" },
      team: members.map((m) => ({ id: m.user.id, name: personName(m.user) ?? "", role: m.user.role })).sort((a, b) => a.name.localeCompare(b.name)),
      can: { rules: isAdmin(s), batch: isAdmin(s) || hasPermission(s.role, s.permissions, "PATIENTS", s.isSuperAdmin === true) },
    };
  }

  /** Vencidas + de hoy que son mías (contador de la barra lateral). */
  static async dueCount(s: TaskSession, now = new Date()) {
    // El contador del menú no espera a recalcular las reglas (era lo que hacía lento /api/shell/summary):
    // se lanzan en segundo plano y el número se actualiza en la próxima consulta.
    void syncTaskRules(s.clinicId).catch((error) => console.error("[tareas] sync en segundo plano falló", error));
    const endToday = chileLocalToDate(chileDateString(new Date(now.getTime() + 86400000)), "00:00");
    const rows = await prisma.task.findMany({
      where: { clinicId: s.clinicId, status: "OPEN", dueAt: { lt: endToday } },
      select: { requiredPermission: true, assignedToUserId: true, assignedRole: true, createdById: true },
      take: 1000,
    });
    return rows.filter((t) => canSeeTask(s, t) && isMine(s, t)).length;
  }

  /** Para el Inicio: mis tareas vencidas y de hoy (hasta 5). */
  static async today(s: TaskSession, now = new Date()) {
    await syncTaskRules(s.clinicId);
    const endToday = chileLocalToDate(chileDateString(new Date(now.getTime() + 86400000)), "00:00");
    const rows = await prisma.task.findMany({
      where: { clinicId: s.clinicId, status: "OPEN", dueAt: { lt: endToday } },
      include,
      orderBy: { dueAt: "asc" },
      take: 200,
    });
    // Vencidas primero; después por hora.
    const rank = (t: TaskRow) => (dueGroup(t.dueAt, t.dueHasTime, now) === "vencidas" ? 0 : 1);
    const mine = rows.filter((t) => canSeeTask(s, t) && isMine(s, t)).sort((a, b) => rank(a) - rank(b) || (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0));
    return { total: mine.length, items: mine.slice(0, 5).map((t) => serialize(t, s)) };
  }

  static async create(
    s: TaskSession,
    input: {
      text?: string | null;
      title?: string | null;
      notes?: string | null;
      type?: TaskType | null;
      dueDate?: string | null;
      dueTime?: string | null;
      assignedToUserId?: string | null;
      assignedRole?: UserRole | null;
      patientId?: string | null;
      appointmentId?: string | null;
      leadId?: string | null;
      priority?: "LOW" | "NORMAL" | "HIGH" | null;
      tags?: string[] | null;
      estimatedMinutes?: number | null;
      recurrence?: Recurrence | null;
      collaboratorIds?: string[] | null;
      dependsOnId?: string | null;
      subtasks?: string[] | null;
    },
  ) {
    let title = input.title?.trim() ?? "";
    let type: TaskType = input.type ?? "OTHER";
    let dueDate = input.dueDate ?? null;
    let dueTime = input.dueTime ?? null;
    if (input.text) {
      // Lenguaje natural: "Llamar a Juan mañana a las 10".
      const now = new Date();
      const clinic = await prisma.clinic.findUnique({ where: { id: s.clinicId }, select: { openingTime: true, closingTime: true } });
      const p = parseTask(input.text, chileDateString(now), {
        now: new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now),
        open: clinic?.openingTime ?? undefined,
        close: clinic?.closingTime ?? undefined,
      });
      title = p.title;
      if (!input.type) type = p.type;
      dueDate = dueDate ?? p.date;
      dueTime = dueTime ?? p.time;
    }
    if (!title) throw new Error("Escribe qué hay que hacer.");
    if (title.length > 200) throw new Error("El título es muy largo (máximo 200 caracteres).");

    // Los vínculos deben ser de la misma sede (aislamiento entre sedes).
    const [patient, appointment, lead, assignee] = await Promise.all([
      input.patientId ? prisma.patient.findFirst({ where: { id: input.patientId, clinicId: s.clinicId }, select: { id: true } }) : null,
      input.appointmentId ? prisma.appointment.findFirst({ where: { id: input.appointmentId, clinicId: s.clinicId }, select: { id: true, patientId: true } }) : null,
      input.leadId ? prisma.crmLead.findFirst({ where: { id: input.leadId, clinicId: s.clinicId }, select: { id: true } }) : null,
      input.assignedToUserId ? prisma.clinicMembership.findFirst({ where: { userId: input.assignedToUserId, clinicId: s.clinicId, status: "ACTIVE" }, select: { userId: true } }) : null,
    ]);
    if (input.patientId && !patient) throw new Error("Ese paciente no es de esta sede.");
    if (input.appointmentId && !appointment) throw new Error("Esa cita no es de esta sede.");
    if (input.leadId && !lead) throw new Error("Ese interesado no es de esta sede.");
    if (input.assignedToUserId && !assignee) throw new Error("Esa persona no es del equipo de esta sede.");
    if (input.leadId && !hasPermission(s.role, s.permissions, "LEADS", s.isSuperAdmin === true)) throw new Error("Acceso denegado.");
    const collaboratorIds = await teamIds(s, input.collaboratorIds);
    const dependsOnId = input.dependsOnId ? (await findVisible(s, input.dependsOnId)).id : null;
    const subtasks = (input.subtasks ?? []).map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 30);

    const t = await prisma.task.create({
      data: {
        clinicId: s.clinicId,
        title,
        notes: input.notes?.trim() || null,
        type,
        origin: "MANUAL",
        ...dueFrom(dueDate, dueTime),
        assignedToUserId: input.assignedToUserId ?? null,
        assignedRole: input.assignedToUserId ? null : input.assignedRole ?? null,
        createdById: s.userId,
        patientId: patient?.id ?? appointment?.patientId ?? null,
        appointmentId: appointment?.id ?? null,
        leadId: lead?.id ?? null,
        // Si va vinculada a un interesado, solo la ve quien tiene Interesados.
        requiredPermission: lead ? "LEADS" : null,
        priority: input.priority ?? "NORMAL",
        tags: cleanTags(input.tags),
        estimatedMinutes: input.estimatedMinutes ?? null,
        recurrence: input.recurrence ?? null,
        collaboratorIds,
        dependsOnId,
        ...(subtasks.length ? { items: { create: subtasks.map((label, position) => ({ label, position })) } } : {}),
      },
      include,
    });
    await notifyNewPeople(s, t.id, t.title, [t.assignedToUserId, ...collaboratorIds]);
    await audit("task.create", s, `task=${t.id}`);
    return serialize(t, s);
  }

  static async update(
    s: TaskSession,
    id: string,
    patch: {
      title?: string;
      notes?: string | null;
      type?: TaskType;
      dueDate?: string | null;
      dueTime?: string | null;
      assignedToUserId?: string | null;
      assignedRole?: UserRole | null;
      status?: "OPEN" | "DONE";
      priority?: "LOW" | "NORMAL" | "HIGH";
      tags?: string[];
      estimatedMinutes?: number | null;
      recurrence?: Recurrence | null;
      collaboratorIds?: string[];
      dependsOnId?: string | null;
      reviewRequested?: boolean;
    },
  ) {
    const t = await findVisible(s, id);
    const data: Prisma.TaskUncheckedUpdateInput = {};
    if (patch.tags !== undefined) data.tags = cleanTags(patch.tags);
    if (patch.estimatedMinutes !== undefined) data.estimatedMinutes = patch.estimatedMinutes;
    if (patch.recurrence !== undefined) data.recurrence = patch.recurrence;
    if (patch.collaboratorIds !== undefined) data.collaboratorIds = await teamIds(s, patch.collaboratorIds);
    if (patch.dependsOnId !== undefined) data.dependsOnId = patch.dependsOnId ? await validDependency(s, t.id, patch.dependsOnId) : null;
    if (patch.reviewRequested !== undefined && t.status === "OPEN") data.reviewRequestedAt = patch.reviewRequested ? new Date() : null;
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new Error("El título no puede quedar vacío.");
      if (t.origin === "AUTOMATIC") throw new Error("El título de una tarea automática no se cambia.");
      data.title = patch.title.trim().slice(0, 200);
    }
    if (patch.notes !== undefined) data.notes = patch.notes?.trim() || null;
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.dueDate !== undefined) Object.assign(data, dueFrom(patch.dueDate, patch.dueTime));
    if (patch.assignedToUserId !== undefined || patch.assignedRole !== undefined) {
      if (patch.assignedToUserId) {
        const ok = await prisma.clinicMembership.findFirst({ where: { userId: patch.assignedToUserId, clinicId: s.clinicId, status: "ACTIVE" } });
        if (!ok) throw new Error("Esa persona no es del equipo de esta sede.");
      }
      data.assignedToUserId = patch.assignedToUserId ?? null;
      data.assignedRole = patch.assignedToUserId ? null : patch.assignedRole ?? null;
    }
    if (patch.status === "DONE" && t.status !== "DONE") {
      // Dependencia: no se cierra mientras la tarea de la que depende siga abierta.
      const dep = patch.dependsOnId !== undefined ? (patch.dependsOnId ? await prisma.task.findFirst({ where: { id: patch.dependsOnId, clinicId: s.clinicId }, select: { title: true, status: true } }) : null) : t.dependsOn;
      if (dep && dep.status === "OPEN") throw new Error(`Primero hay que cerrar «${dep.title}».`);
      data.status = "DONE";
      data.completedAt = new Date();
      data.completedById = s.userId;
      data.closedReason = null;
      data.reviewRequestedAt = null;
    }
    if (patch.status === "OPEN" && t.status !== "OPEN") {
      data.status = "OPEN";
      data.completedAt = null;
      data.completedById = null;
      data.closedReason = null;
    }
    const updated = await prisma.task.update({ where: { id: t.id }, data, include });
    // Quien se suma ahora (responsable o colaborador) recibe el mismo aviso que al crear.
    const before = new Set([t.assignedToUserId, ...asStrings(t.collaboratorIds)]);
    const added = [updated.assignedToUserId, ...asStrings(updated.collaboratorIds)].filter((u) => u && !before.has(u));
    if (added.length) await notifyNewPeople(s, t.id, updated.title, added);
    if (data.status === "DONE") {
      // Al cerrar: se detiene el cronómetro que siguiera corriendo y, si se repite, nace la siguiente.
      await stopRunningTimers(t.id);
      if (updated.recurrence && RECURRENCES.includes(updated.recurrence as Recurrence)) await createNextOccurrence(s, updated);
    }
    const what = patch.status === "DONE" ? "task.complete" : patch.status === "OPEN" ? "task.reopen" : "task.update";
    await audit(what, s, `task=${t.id}`);
    return serialize(updated, s);
  }

  // ── Seguimiento (CRM fase 1): detalle, subtareas, comentarios, cronómetro y plantillas ──

  /** Lo que muestra el panel de una tarea además de su resumen. */
  static async detail(s: TaskSession, id: string) {
    const t = await findVisible(s, id);
    const [items, comments] = await Promise.all([
      prisma.taskItem.findMany({ where: { taskId: t.id }, orderBy: { position: "asc" }, select: { id: true, label: true, status: true, doneAt: true } }),
      prisma.taskComment.findMany({
        where: { taskId: t.id },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: { id: true, body: true, mentions: true, createdAt: true, authorId: true, author: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);
    return {
      task: serialize(t, s),
      subtasks: t.isBatch ? [] : items.map((i) => ({ id: i.id, label: i.label, done: i.status !== "PENDING", doneAt: i.doneAt?.toISOString() ?? null })),
      comments: comments.map((c) => ({ id: c.id, body: c.body, mentions: asStrings(c.mentions), createdAt: c.createdAt.toISOString(), authorName: personName(c.author) ?? "Alguien", mine: c.authorId === s.userId })),
    };
  }

  static async addSubtask(s: TaskSession, id: string, label: string) {
    const t = await findVisible(s, id);
    if (t.isBatch) throw new Error("Un envío a varios pacientes no tiene pasos.");
    const text = label.trim().slice(0, 200);
    if (!text) throw new Error("Escribe la subtarea.");
    const count = await prisma.taskItem.count({ where: { taskId: t.id } });
    if (count >= 50) throw new Error("Máximo 50 subtareas por tarea.");
    const max = await prisma.taskItem.aggregate({ where: { taskId: t.id }, _max: { position: true } });
    const item = await prisma.taskItem.create({ data: { taskId: t.id, label: text, position: (max._max.position ?? -1) + 1 }, select: { id: true, label: true, status: true, doneAt: true } });
    return { id: item.id, label: item.label, done: false, doneAt: null };
  }

  static async updateSubtask(s: TaskSession, id: string, itemId: string, patch: { done?: boolean; label?: string }) {
    const t = await findVisible(s, id);
    const data: Prisma.TaskItemUpdateManyMutationInput = {};
    if (patch.label !== undefined) {
      if (!patch.label.trim()) throw new Error("La subtarea no puede quedar vacía.");
      data.label = patch.label.trim().slice(0, 200);
    }
    if (patch.done !== undefined) Object.assign(data, patch.done ? { status: "DONE", doneAt: new Date(), doneById: s.userId } : { status: "PENDING", doneAt: null, doneById: null });
    const r = await prisma.taskItem.updateMany({ where: { id: itemId, taskId: t.id }, data });
    if (!r.count) throw new Error("Subtarea no encontrada.");
  }

  static async removeSubtask(s: TaskSession, id: string, itemId: string) {
    const t = await findVisible(s, id);
    const r = await prisma.taskItem.deleteMany({ where: { id: itemId, taskId: t.id } });
    if (!r.count) throw new Error("Subtarea no encontrada.");
  }

  /** Comentario; cada @mención avisa por la campana (solo el título de la tarea, nada del comentario). */
  static async addComment(s: TaskSession, id: string, body: string, mentions: string[]) {
    const t = await findVisible(s, id);
    const text = body.trim().slice(0, 2000);
    if (!text) throw new Error("Escribe el comentario.");
    const mentioned = (await teamIds(s, mentions)).filter((u) => u !== s.userId);
    const [comment, author] = await Promise.all([
      prisma.taskComment.create({ data: { taskId: t.id, authorId: s.userId, body: text, mentions: mentioned }, select: { id: true, createdAt: true } }),
      prisma.user.findUnique({ where: { id: s.userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } }),
    ]);
    if (mentioned.length) {
      const authorName = personName(author) ?? "Alguien del equipo";
      await prisma.internalAlert.create({
        data: {
          clinicId: s.clinicId,
          createdById: s.userId,
          eventType: "CUSTOM",
          title: "Te mencionaron en una tarea",
          message: `${authorName} te mencionó en «${t.title.slice(0, 120)}».`,
          referenceType: "TASK",
          referenceId: t.id,
          recipients: { create: mentioned.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const, deliveryError: "Mención en una tarea: solo aviso en la campana." })) },
        },
      });
    }
    await audit("task.comment", s, `task=${t.id} menciones=${mentioned.length}`);
    return { id: comment.id, body: text, mentions: mentioned, createdAt: comment.createdAt.toISOString(), authorName: personName(author) ?? "Yo", mine: true };
  }

  /** Cronómetro: uno corriendo por persona (al iniciar otro, el anterior se detiene). */
  static async timer(s: TaskSession, id: string, action: "start" | "stop") {
    const t = await findVisible(s, id);
    const now = new Date();
    const running = await prisma.taskTimeEntry.findMany({ where: { userId: s.userId, endedAt: null, task: { clinicId: s.clinicId } }, select: { id: true, taskId: true, startedAt: true } });
    for (const r of running) {
      if (action === "start" && r.taskId === t.id) continue;
      await prisma.taskTimeEntry.update({ where: { id: r.id }, data: { endedAt: now, minutes: Math.max(1, Math.round((now.getTime() - r.startedAt.getTime()) / 60000)) } });
    }
    if (action === "start" && !running.some((r) => r.taskId === t.id)) {
      if (t.status !== "OPEN") throw new Error("La tarea ya está hecha.");
      await prisma.taskTimeEntry.create({ data: { taskId: t.id, userId: s.userId, startedAt: now } });
    }
    const updated = await prisma.task.findFirstOrThrow({ where: { id: t.id }, include });
    return serialize(updated, s);
  }

  static async templates(s: TaskSession) {
    const rows = await prisma.taskTemplateSet.findMany({ where: { clinicId: s.clinicId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, description: true, items: true, createdById: true } });
    return [
      ...BUILTIN_TEMPLATES.map((b) => ({ id: b.key, name: b.name, description: b.description, items: b.items, builtin: true, canDelete: false })),
      ...rows.map((r) => ({ id: r.id, name: r.name, description: r.description, items: (Array.isArray(r.items) ? r.items : []) as TemplateItem[], builtin: false, canDelete: r.createdById === s.userId || isAdmin(s) })),
    ];
  }

  static async createTemplate(s: TaskSession, input: { name: string; description?: string; items: TemplateItem[] }) {
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new Error("Ponle un nombre a la plantilla.");
    if (!input.items.length) throw new Error("Agrega al menos una tarea a la plantilla.");
    const count = await prisma.taskTemplateSet.count({ where: { clinicId: s.clinicId } });
    if (count >= 40) throw new Error("La sede ya tiene 40 plantillas.");
    const t = await prisma.taskTemplateSet.create({
      data: { clinicId: s.clinicId, name, description: input.description?.trim().slice(0, 300) ?? "", items: input.items.slice(0, 20) as unknown as Prisma.InputJsonValue, createdById: s.userId },
      select: { id: true },
    });
    await audit("task.template.create", s, `plantilla=${t.id}`);
    return t.id;
  }

  static async deleteTemplate(s: TaskSession, id: string) {
    const t = await prisma.taskTemplateSet.findFirst({ where: { id, clinicId: s.clinicId }, select: { id: true, createdById: true } });
    if (!t) throw new Error("Plantilla no encontrada.");
    if (t.createdById !== s.userId && !isAdmin(s)) throw new Error("Acceso denegado.");
    await prisma.taskTemplateSet.delete({ where: { id: t.id } });
    await audit("task.template.delete", s, `plantilla=${t.id}`);
  }

  /** Crea de una vez las tareas de una plantilla, contando los días desde `startDate`. */
  static async applyTemplate(s: TaskSession, key: string, input: { startDate: string; assignedToUserId?: string | null; patientId?: string | null; leadId?: string | null }) {
    const all = await TareasService.templates(s);
    const tpl = all.find((x) => x.id === key);
    if (!tpl) throw new Error("Plantilla no encontrada.");
    const [patient, lead] = await Promise.all([
      input.patientId ? prisma.patient.findFirst({ where: { id: input.patientId, clinicId: s.clinicId }, select: { firstName: true, lastName: true } }) : null,
      input.leadId ? prisma.crmLead.findFirst({ where: { id: input.leadId, clinicId: s.clinicId }, select: { name: true } }) : null,
    ]);
    const who = patient ? shortName(patient) : lead ? lead.name.trim() : null;
    const created: TaskDTO[] = [];
    for (const item of tpl.items) {
      created.push(
        await TareasService.create(s, {
          title: who ? `${item.title} · ${who}`.slice(0, 200) : item.title,
          type: item.type,
          priority: item.priority,
          dueDate: shiftDay(input.startDate, Math.max(0, item.offsetDays)),
          assignedToUserId: input.assignedToUserId ?? null,
          patientId: input.patientId ?? null,
          leadId: input.leadId ?? null,
          tags: [tpl.name],
        }),
      );
    }
    await audit("task.template.apply", s, `plantilla=${tpl.id} tareas=${created.length}`);
    return created;
  }

  static async remove(s: TaskSession, id: string) {
    const t = await findVisible(s, id);
    if (t.origin === "AUTOMATIC") throw new Error("Las tareas automáticas no se borran: se cierran solas cuando se resuelve lo pendiente, o puedes marcarlas como hechas.");
    if (t.createdById !== s.userId && !isAdmin(s)) throw new Error("Acceso denegado.");
    await prisma.task.delete({ where: { id: t.id } });
    await audit("task.delete", s, `task=${t.id}`);
  }

  // ── Tareas por lote ───────────────────────────────────────────────────────

  static async createBatch(s: TaskSession, input: { title: string; subject: string; message: string; patientIds: string[]; dueDate?: string | null }) {
    if (!isAdmin(s) && !hasPermission(s.role, s.permissions, "PATIENTS", s.isSuperAdmin === true)) throw new Error("Acceso denegado.");
    const title = input.title.trim();
    if (!title) throw new Error("Ponle un nombre a la tarea, por ejemplo \"Enviar presupuesto\".");
    if (!input.subject.trim() || !input.message.trim()) throw new Error("Escribe el asunto y el mensaje del correo.");
    const ids = Array.from(new Set(input.patientIds)).slice(0, 500);
    if (!ids.length) throw new Error("Agrega al menos un paciente.");
    const patients = await prisma.patient.findMany({
      where: { id: { in: ids }, clinicId: s.clinicId, isActive: true },
      select: { id: true, firstName: true, lastName: true, email: true, communicationsConsent: true },
    });
    if (patients.length !== ids.length) throw new Error("Algunos pacientes no son de esta sede.");
    const order = new Map(ids.map((id, i) => [id, i]));
    patients.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const t = await prisma.task.create({
      data: {
        clinicId: s.clinicId,
        title,
        type: "MESSAGE",
        origin: "MANUAL",
        isBatch: true,
        batchAction: "ENVIAR_CORREO",
        batchSubject: input.subject.trim().slice(0, 150),
        batchMessage: input.message.trim().slice(0, 5000),
        requiredPermission: "PATIENTS",
        createdById: s.userId,
        assignedToUserId: s.userId,
        ...dueFrom(input.dueDate ?? chileDateString(new Date()), null),
        items: {
          create: patients.map((p, i) => {
            // Ley 19.628 / 21.719: sin consentimiento registrado no se envía.
            const note = p.communicationsConsent !== true ? "Sin consentimiento de comunicaciones" : !p.email ? "Sin correo" : null;
            return { label: shortName(p), patientId: p.id, position: i, status: note ? ("SKIPPED" as const) : ("PENDING" as const), note };
          }),
        },
      },
      include,
    });
    await audit("task.batch.create", s, `task=${t.id} pacientes=${patients.length}`);
    return serialize(t, s);
  }

  static async batchItems(s: TaskSession, id: string) {
    const t = await findVisible(s, id);
    if (!t.isBatch) throw new Error("Esta tarea no es un envío a varios pacientes.");
    const items = await prisma.taskItem.findMany({
      where: { taskId: t.id },
      orderBy: { position: "asc" },
      select: { id: true, label: true, status: true, note: true, doneAt: true, patientId: true, appointmentId: true },
    });
    return {
      task: serialize(t, s),
      subject: t.batchSubject,
      message: t.batchMessage,
      items: items.map((i) => ({ ...i, doneAt: i.doneAt?.toISOString() ?? null })),
    };
  }

  /** Envía a un ítem o a todos los pendientes. Cada ítem se marca solo al enviarse. */
  static async sendBatch(s: TaskSession, id: string, itemId?: string | null) {
    const t = await findVisible(s, id);
    if (!t.isBatch || t.batchAction !== "ENVIAR_CORREO") throw new Error("Esta tarea no envía mensajes.");
    const items = await prisma.taskItem.findMany({
      where: { taskId: t.id, status: { in: ["PENDING", "FAILED"] }, ...(itemId ? { id: itemId } : {}) },
      include: { patient: { select: { firstName: true, email: true, communicationsConsent: true, clinicId: true } } },
      orderBy: { position: "asc" },
    });
    const clinic = await prisma.clinic.findUnique({ where: { id: s.clinicId }, select: { name: true } });
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    for (const it of items) {
      const p = it.patient;
      // Se revisa de nuevo al enviar: el consentimiento pudo cambiar.
      if (!p || p.clinicId !== s.clinicId || p.communicationsConsent !== true || !p.email) {
        await prisma.taskItem.update({ where: { id: it.id }, data: { status: "SKIPPED", note: !p?.email ? "Sin correo" : "Sin consentimiento de comunicaciones" } });
        skipped += 1;
        continue;
      }
      const body = (t.batchMessage ?? "").replace(/\{nombre\}/gi, p.firstName);
      const html = `${body
        .split(/\n{2,}/)
        .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br/>")}</p>`)
        .join("")}<p style="color:#5d6b79;font-size:12px">${escapeHtml(clinic?.name ?? "")}</p>`;
      const res = await sendEmail({ origin: "", to: p.email, subject: t.batchSubject ?? t.title, html });
      if (res.ok) {
        await prisma.taskItem.update({ where: { id: it.id }, data: { status: "DONE", note: null, doneAt: new Date(), doneById: s.userId } });
        sent += 1;
      } else {
        await prisma.taskItem.update({ where: { id: it.id }, data: { status: "FAILED", note: res.error } });
        failed += 1;
      }
    }
    const pending = await prisma.taskItem.count({ where: { taskId: t.id, status: { in: ["PENDING", "FAILED"] } } });
    if (pending === 0 && t.status === "OPEN") {
      await prisma.task.update({ where: { id: t.id }, data: { status: "DONE", completedAt: new Date(), completedById: s.userId, closedReason: "enviado" } });
    }
    await audit("task.batch.send", s, `task=${t.id} enviados=${sent} fallidos=${failed} omitidos=${skipped}`);
    return { sent, failed, skipped, pending };
  }

  // ── Reglas ────────────────────────────────────────────────────────────────

  static async rules(s: TaskSession) {
    const monthStart = chileLocalToDate(`${chileDateString(new Date()).slice(0, 7)}-01`, "00:00");
    const [enabled, created, open] = await Promise.all([
      enabledRules(s.clinicId),
      prisma.task.groupBy({ by: ["ruleKey"], _count: { _all: true }, where: { clinicId: s.clinicId, origin: "AUTOMATIC", createdAt: { gte: monthStart } } }),
      prisma.task.groupBy({ by: ["ruleKey"], _count: { _all: true }, where: { clinicId: s.clinicId, status: "OPEN", origin: "AUTOMATIC" } }),
    ]);
    return RULES.map((r) => ({ ...r, enabled: enabled.get(r.key) ?? r.defaultEnabled, open: open.find((o) => o.ruleKey === r.key)?._count._all ?? 0, createdThisMonth: created.find((o) => o.ruleKey === r.key)?._count._all ?? 0 }));
  }

  static async setRule(s: TaskSession, ruleKey: string, enabled: boolean) {
    if (!isAdmin(s)) throw new Error("Acceso denegado.");
    const meta = ruleMeta(ruleKey);
    if (!meta) throw new Error("Esa regla no existe.");
    await prisma.taskRuleSetting.upsert({
      where: { clinicId_ruleKey: { clinicId: s.clinicId, ruleKey } },
      create: { clinicId: s.clinicId, ruleKey, enabled, updatedBy: s.userId },
      update: { enabled, updatedBy: s.userId },
    });
    await audit("task.rule.set", s, `regla=${ruleKey} encendida=${enabled}`);
    await syncTaskRules(s.clinicId, { force: true, only: [meta.key as RuleKey] });
    return TareasService.rules(s);
  }
}

/** Etiquetas limpias: sin espacios de más, sin repetir, máximo 10 de 40 caracteres. */
function cleanTags(tags: string[] | null | undefined) {
  return Array.from(new Set((tags ?? []).map((t) => t.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))).slice(0, 10);
}

/** Solo personas activas del equipo de la sede (colaboradores, menciones). */
/** Avisa en la campana a quien recibe la tarea (responsable o colaborador), salvo quien la crea. */
async function notifyNewPeople(s: TaskSession, taskId: string, title: string, userIds: Array<string | null | undefined>) {
  const people = Array.from(new Set(userIds.filter((u): u is string => Boolean(u) && u !== s.userId)));
  if (!people.length) return;
  const author = await prisma.user.findUnique({ where: { id: s.userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } });
  await prisma.internalAlert.create({
    data: {
      clinicId: s.clinicId,
      createdById: s.userId,
      eventType: "CUSTOM",
      title: "Te asignaron una tarea",
      message: `${personName(author) ?? "Alguien del equipo"} te asignó «${title.slice(0, 120)}».`,
      referenceType: "TASK",
      referenceId: taskId,
      recipients: { create: people.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const, deliveryError: "Asignación de tarea: solo aviso en la campana." })) },
    },
  });
}

async function teamIds(s: TaskSession, ids: string[] | null | undefined) {
  const wanted = Array.from(new Set((ids ?? []).filter(Boolean))).slice(0, 20);
  if (!wanted.length) return [];
  const members = await prisma.clinicMembership.findMany({ where: { clinicId: s.clinicId, status: "ACTIVE", userId: { in: wanted } }, select: { userId: true } });
  return members.map((m) => m.userId);
}

/** La dependencia debe ser de la sede, visible y sin ciclos (A depende de B que depende de A). */
async function validDependency(s: TaskSession, taskId: string, dependsOnId: string) {
  if (dependsOnId === taskId) throw new Error("Una tarea no puede depender de sí misma.");
  const dep = await findVisible(s, dependsOnId);
  let cursor: string | null = dep.dependsOnId;
  for (let i = 0; cursor && i < 20; i++) {
    if (cursor === taskId) throw new Error("Eso formaría un círculo: esa tarea ya depende de esta.");
    const next: { dependsOnId: string | null } | null = await prisma.task.findFirst({ where: { id: cursor, clinicId: s.clinicId }, select: { dependsOnId: true } });
    cursor = next?.dependsOnId ?? null;
  }
  return dep.id;
}

async function stopRunningTimers(taskId: string) {
  const now = new Date();
  const running = await prisma.taskTimeEntry.findMany({ where: { taskId, endedAt: null }, select: { id: true, startedAt: true } });
  for (const r of running) await prisma.taskTimeEntry.update({ where: { id: r.id }, data: { endedAt: now, minutes: Math.max(1, Math.round((now.getTime() - r.startedAt.getTime()) / 60000)) } });
}

/** Tarea que se repite: al cerrarla nace la siguiente (una sola vez por tarea, gracias a dedupeKey). */
async function createNextOccurrence(s: TaskSession, t: TaskRow) {
  const recurrence = t.recurrence as Recurrence;
  const fromDay = chileDateString(t.dueAt ?? new Date());
  let day = nextOccurrence(fromDay, recurrence);
  const today = chileDateString(new Date());
  while (day < today) day = nextOccurrence(day, recurrence);
  const time = t.dueHasTime && t.dueAt ? chileClock.format(t.dueAt) : null;
  const items = t.isBatch ? [] : await prisma.taskItem.findMany({ where: { taskId: t.id }, orderBy: { position: "asc" }, select: { label: true } });
  try {
    const next = await prisma.task.create({
      data: {
        clinicId: t.clinicId,
        title: t.title,
        notes: t.notes,
        type: t.type,
        origin: "MANUAL",
        priority: t.priority,
        ...dueFrom(day, time),
        assignedToUserId: t.assignedToUserId,
        assignedRole: t.assignedRole,
        requiredPermission: t.requiredPermission,
        createdById: t.createdById ?? s.userId,
        patientId: t.patientId,
        leadId: t.leadId,
        tags: t.tags ?? [],
        estimatedMinutes: t.estimatedMinutes,
        recurrence: t.recurrence,
        collaboratorIds: t.collaboratorIds ?? [],
        dedupeKey: `rec:${t.id}`,
        ...(items.length ? { items: { create: items.map((i, position) => ({ label: i.label, position })) } } : {}),
      },
      select: { id: true },
    });
    await audit("task.recurrence.next", s, `task=${t.id} siguiente=${next.id}`);
  } catch (e) {
    // P2002: ya se creó la siguiente (se cerró, se abrió y se volvió a cerrar).
    if (!(e instanceof Error && "code" in e && (e as { code?: string }).code === "P2002")) throw e;
  }
}

function escapeHtml(v: string) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

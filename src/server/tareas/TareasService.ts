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
} satisfies Prisma.TaskInclude;

type TaskRow = Prisma.TaskGetPayload<{ include: typeof include }>;

function serialize(t: TaskRow, s: TaskSession) {
  const total = t.items.length;
  const done = t.items.filter((i) => i.status !== "PENDING").length;
  return {
    id: t.id,
    title: t.title,
    notes: t.notes,
    type: t.type,
    status: t.status,
    priority: (t.priority === "HIGH" || t.priority === "LOW" ? t.priority : "NORMAL") as "LOW" | "NORMAL" | "HIGH",
    origin: t.origin,
    ruleKey: t.ruleKey,
    ruleLabel: t.ruleKey ? ruleMeta(t.ruleKey)?.label ?? null : null,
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
    // Solo nombre corto y id: lo mínimo para identificar (D-98).
    patient: t.patient ? { id: t.patient.id, name: shortName(t.patient) } : null,
    lead: t.lead ? { id: t.lead.id, name: t.lead.name?.trim() || "Interesado" } : null,
    appointment: t.appointment ? { id: t.appointment.id, startAt: t.appointment.startAt.toISOString() } : null,
    mine: isMine(s, t),
    canDelete: t.origin === "MANUAL" && (t.createdById === s.userId || isAdmin(s)),
  };
}

export type TaskDTO = ReturnType<typeof serialize>;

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
    const [open, closed, members] = await Promise.all([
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
    },
  ) {
    let title = input.title?.trim() ?? "";
    let type: TaskType = input.type ?? "OTHER";
    let dueDate = input.dueDate ?? null;
    let dueTime = input.dueTime ?? null;
    if (input.text) {
      // Lenguaje natural: "Llamar a Juan mañana a las 10".
      const p = parseTask(input.text, chileDateString(new Date()));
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
      },
      include,
    });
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
    },
  ) {
    const t = await findVisible(s, id);
    const data: Prisma.TaskUncheckedUpdateInput = {};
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
      data.status = "DONE";
      data.completedAt = new Date();
      data.completedById = s.userId;
      data.closedReason = null;
    }
    if (patch.status === "OPEN" && t.status !== "OPEN") {
      data.status = "OPEN";
      data.completedAt = null;
      data.completedById = null;
      data.closedReason = null;
    }
    const updated = await prisma.task.update({ where: { id: t.id }, data, include });
    const what = patch.status === "DONE" ? "task.complete" : patch.status === "OPEN" ? "task.reopen" : "task.update";
    await audit(what, s, `task=${t.id}`);
    return serialize(updated, s);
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
    if (!t.isBatch) throw new Error("Esta tarea no es por lote.");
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
    const [enabled, open] = await Promise.all([
      enabledRules(s.clinicId),
      prisma.task.groupBy({ by: ["ruleKey"], _count: { _all: true }, where: { clinicId: s.clinicId, status: "OPEN", origin: "AUTOMATIC" } }),
    ]);
    return RULES.map((r) => ({ ...r, enabled: enabled.get(r.key) ?? r.defaultEnabled, open: open.find((o) => o.ruleKey === r.key)?._count._all ?? 0 }));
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

function escapeHtml(v: string) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

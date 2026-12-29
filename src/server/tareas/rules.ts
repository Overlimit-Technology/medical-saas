import { Prisma, type UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BLANK_VISIT } from "@/server/clinical/visitState";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { RULES, ruleMeta, shortName, type RuleKey, type TaskTypeKey } from "@/lib/tasks/catalog";
import { SURVEY_LOW_SCORE } from "@/lib/surveys";
import { loadOverdueControls } from "@/server/seguimiento/controls";
import { MAINTENANCE_TASK_DAYS } from "@/lib/resources/maintenance";
import { MaintenanceService } from "@/server/resources/MaintenanceService";
import { monthName } from "@/lib/inventory/monthly";
import { InventoryService } from "@/server/inventory/InventoryService";
import { countDue, syncNotices } from "@/server/inventory/notices";
import { getReportes } from "@/server/reportes/ReportesService";
import { SocialPostsService } from "@/server/crm/SocialPostsService";
import { performanceAlerts, type PerformanceAlert } from "@/lib/reportes/alerts";

// F-044: los indicadores se calculan como mucho cada 6 horas por sede (la sincronización corre cada minuto).
const PERFORMANCE_TTL_MS = 6 * 60 * 60_000;
const performanceCache = new Map<string, { at: number; alerts: PerformanceAlert[] }>();
import { AuditService } from "@/server/audit/AuditService";
import { VacationsService } from "@/server/vacations/VacationsService";

/**
 * Reglas automáticas de Tareas (sesión 7). Cada regla calcula "lo que hoy está pendiente";
 * la sincronización crea la tarea si no existe (sin duplicar, por `dedupeKey`), actualiza las abiertas
 * y cierra sola las que ya no están pendientes ("resuelto"). Nunca reabre una tarea que alguien cerró a mano.
 * Si el Administrador apaga una regla, sus tareas abiertas se cancelan ("regla_desactivada") y vuelven
 * a abrirse si la enciende otra vez y lo pendiente sigue ahí.
 */

type DesiredItem = { key: string; label: string; patientId?: string | null; appointmentId?: string | null; leadId?: string | null; done: boolean; skippedNote?: string | null };

export type DesiredTask = {
  dedupeKey: string;
  title: string;
  type: TaskTypeKey;
  dueAt: Date | null;
  dueHasTime: boolean;
  assignedToUserId?: string | null;
  assignedRole?: UserRole | null;
  patientId?: string | null;
  appointmentId?: string | null;
  leadId?: string | null;
  paymentId?: string | null;
  clinicalVisitId?: string | null;
  clinicalRecordId?: string | null;
  items?: DesiredItem[];
};

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const hhmm = (d: Date) => new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(d);
const dayLabel = (d: Date) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" }).format(d);
/** Vence hoy (sin hora): mediodía de Chile, para que caiga en "Hoy". */
const todayDue = (today: string) => chileLocalToDate(today, "12:00");

type Ctx = { clinicId: string; now: Date; today: string };

const COMPUTE: Record<RuleKey, (c: Ctx) => Promise<DesiredTask[]>> = {
  async RESERVA_ONLINE({ clinicId, now, today }) {
    const alerts = await prisma.internalAlert.findMany({
      where: { clinicId, title: "Nueva reserva online", referenceType: "APPOINTMENT", createdAt: { gte: new Date(now.getTime() - 14 * 86400000) } },
      select: { referenceId: true },
    });
    const ids = alerts.map((a) => a.referenceId).filter((v): v is string => Boolean(v));
    if (!ids.length) return [];
    const rows = await prisma.appointment.findMany({
      where: { id: { in: ids }, clinicId, status: "SCHEDULED", startAt: { gte: now } },
      select: { id: true, startAt: true, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    return rows.map((a) => ({
      dedupeKey: `RESERVA_ONLINE:${a.id}`,
      title: `Llamar para confirmar reserva online · ${shortName(a.patient)} (${dayLabel(a.startAt)} ${hhmm(a.startAt)})`,
      type: "CALL",
      dueAt: todayDue(today),
      dueHasTime: false,
      patientId: a.patient.id,
      appointmentId: a.id,
    }));
  },

  async CITA_MANANA({ clinicId, today }) {
    const tomorrow = addDaysToDateString(today, 1);
    const start = chileLocalToDate(tomorrow, "00:00");
    const end = chileLocalToDate(addDaysToDateString(tomorrow, 1), "00:00");
    const rows = await prisma.appointment.findMany({
      where: { clinicId, startAt: { gte: start, lt: end } },
      orderBy: { startAt: "asc" },
      select: { id: true, startAt: true, status: true, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    if (!rows.some((a) => a.status === "SCHEDULED")) return [];
    return [
      {
        dedupeKey: `CITA_MANANA:${tomorrow}`,
        title: `Confirmar citas de mañana (${dayLabel(start)})`,
        type: "CONFIRM",
        dueAt: chileLocalToDate(today, "18:00"),
        dueHasTime: true,
        items: rows.map((a) => ({
          key: a.id,
          label: `${hhmm(a.startAt)} · ${shortName(a.patient)}`,
          patientId: a.patient.id,
          appointmentId: a.id,
          done: a.status !== "SCHEDULED",
          skippedNote: a.status === "CANCELLED" ? "Cancelada" : a.status === "NO_SHOW" ? "No vino" : null,
        })),
      },
    ];
  },

  async PAGO_VENCIDO({ clinicId, now, today }) {
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    const since = new Date(now.getTime() - 60 * 86400000);
    const todayStart = chileLocalToDate(today, "00:00");
    const [payments, appts] = await Promise.all([
      prisma.paymentHistory.findMany({
        where: { status: "PENDING", recordedAt: { lt: weekAgo, gte: since }, patientTreatment: { patient: { clinicId } } },
        select: { id: true, recordedAt: true, patientTreatment: { select: { treatment: { select: { name: true } }, patient: { select: { id: true, firstName: true, lastName: true } } } } },
      }),
      prisma.appointment.findMany({
        where: { clinicId, status: "COMPLETED", paymentStatus: "PENDING", startAt: { lt: todayStart, gte: since } },
        select: { id: true, startAt: true, patient: { select: { id: true, firstName: true, lastName: true } } },
      }),
    ]);
    return [
      ...payments.map((p) => ({
        dedupeKey: `PAGO:${p.id}`,
        title: `Cobrar a ${shortName(p.patientTreatment.patient)} · ${p.patientTreatment.treatment.name}`,
        type: "CHARGE" as const,
        dueAt: todayDue(today),
        dueHasTime: false,
        patientId: p.patientTreatment.patient.id,
        paymentId: p.id,
      })),
      ...appts.map((a) => ({
        dedupeKey: `PAGO_CITA:${a.id}`,
        title: `Cobrar la cita del ${dayLabel(a.startAt)} · ${shortName(a.patient)}`,
        type: "CHARGE" as const,
        dueAt: todayDue(today),
        dueHasTime: false,
        patientId: a.patient.id,
        appointmentId: a.id,
      })),
    ];
  },

  async LEAD_CALIENTE({ clinicId, now, today }) {
    const dayAgo = new Date(now.getTime() - 86400000);
    const leads = await prisma.crmLead.findMany({
      where: {
        clinicId,
        archived: false,
        OR: [{ aiTemperature: "HOT" }, { priority: "urgent" }],
        messages: { none: { direction: "outbound", createdAt: { gte: dayAgo } } },
        activities: { none: { userId: { not: null }, createdAt: { gte: dayAgo } } },
      },
      select: { id: true, name: true },
    });
    return leads.map((l) => ({
      dedupeKey: `LEAD:${l.id}:${today}`,
      title: `Responder hoy · ${l.name?.trim() || "Interesado sin nombre"}`,
      type: "MESSAGE" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      leadId: l.id,
    }));
  },

  async FICHA_SIN_CERRAR({ clinicId, now, today }) {
    const visits = await prisma.clinicalVisit.findMany({
      where: {
        clinicId,
        startedAt: { lt: chileLocalToDate(today, "00:00"), gte: new Date(now.getTime() - 30 * 86400000) },
        closedAt: null,
        observations: { none: { status: "FINAL" } },
        NOT: BLANK_VISIT,
      },
      select: { id: true, startedAt: true, doctorId: true, appointmentId: true, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    return visits.map((v) => ({
      dedupeKey: `FICHA:${v.id}`,
      title: `Cerrar la ficha del ${dayLabel(v.startedAt)} · ${shortName(v.patient)}`,
      type: "RECORD" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      assignedToUserId: v.doctorId,
      patientId: v.patient.id,
      appointmentId: v.appointmentId,
      clinicalVisitId: v.id,
    }));
  },

  async CONSENTIMIENTO_SIN_FIRMAR({ clinicId, now, today }) {
    const records = await prisma.clinicalRecord.findMany({
      where: { clinicId, createdAt: { gte: new Date(now.getTime() - 60 * 86400000) }, template: { templateType: "CONSENT", fields: { some: { fieldType: "SIGNATURE" } } } },
      select: {
        id: true,
        doctorId: true,
        appointmentId: true,
        patient: { select: { id: true, firstName: true, lastName: true } },
        template: { select: { name: true, fields: { where: { fieldType: "SIGNATURE" }, select: { id: true } } } },
        values: { select: { fieldId: true, value: true } },
      },
    });
    const unsigned = records.filter((r) => r.template.fields.some((f) => !r.values.find((v) => v.fieldId === f.id && v.value.trim())));
    return unsigned.map((r) => ({
      dedupeKey: `CONSENT:${r.id}`,
      title: `Falta la firma de "${r.template.name}" · ${shortName(r.patient)}`,
      type: "SIGNATURE" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      assignedToUserId: r.doctorId,
      patientId: r.patient.id,
      appointmentId: r.appointmentId,
      clinicalRecordId: r.id,
    }));
  },

  async VACACIONES({ clinicId, today }) {
    const items = await VacationsService.listByClinic(clinicId);
    return items
      .filter((v) => v.status === "pending")
      .map((v) => ({
        dedupeKey: `VACACIONES:${v.id}`,
        title: `Responder solicitud de vacaciones · ${v.userName}`,
        type: "APPROVAL" as const,
        dueAt: todayDue(today),
        dueHasTime: false,
      }));
  },

  async LIQUIDACION_LISTA({ clinicId, today }) {
    const [y, m] = today.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    const month = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
    const from = chileLocalToDate(`${month}-01`, "00:00");
    const to = chileLocalToDate(`${today.slice(0, 7)}-01`, "00:00");
    const [sessions, notified] = await Promise.all([
      prisma.appointment.count({ where: { clinicId, status: "COMPLETED", startAt: { gte: from, lt: to } } }),
      prisma.professionalInvoice.count({ where: { clinicId, month, notifiedAt: { not: null } } }),
    ]);
    if (sessions === 0 || notified > 0) return [];
    return [
      {
        dedupeKey: `LIQUIDACION:${month}`,
        title: `Cerrar la liquidación de ${MONTHS[prev.getUTCMonth()]} y avisar a los profesionales`,
        type: "APPROVAL",
        dueAt: todayDue(today),
        dueHasTime: false,
      },
    ];
  },

  // Encuesta de satisfacción con nota baja: el Administrador llama al paciente. El título lleva solo
  // el nombre corto; el comentario se lee en CRM > Reputación.
  async ENCUESTA_BAJA({ clinicId, now, today }) {
    const surveys = await prisma.satisfactionSurvey.findMany({
      where: { clinicId, score: { lte: SURVEY_LOW_SCORE }, respondedAt: { gte: new Date(now.getTime() - 14 * 86400000) } },
      select: { id: true, appointmentId: true, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    return surveys.map((s) => ({
      dedupeKey: `ENCUESTA:${s.id}`,
      title: `Llamar a paciente insatisfecho · ${shortName(s.patient)}`,
      type: "CALL" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      assignedRole: "ADMIN" as const,
      patientId: s.patient.id,
      appointmentId: s.appointmentId,
    }));
  },

  async CONTROL_VENCIDO({ clinicId, now, today }) {
    const rows = await loadOverdueControls(clinicId, { now, today });
    const short = (iso: string) => dayLabel(new Date(`${iso}T12:00:00-03:00`));
    return rows.map((c) => ({
      // Con la fecha en la llave: si vuelve a hacerse el tratamiento, el próximo control es otra tarea.
      dedupeKey: `CONTROL:${c.patientId}:${c.treatmentId}:${c.dueDate}`,
      title: `Llamar para control de ${c.treatmentName} · ${shortName(c.patient)} (tocaba el ${short(c.dueDate)})`,
      type: "CALL" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      patientId: c.patientId,
    }));
  },

  async MANTENCION_EQUIPO({ clinicId, today }) {
    const rows = (await MaintenanceService.schedule(clinicId, today)).filter((r) => r.due && r.due <= addDaysToDateString(today, MAINTENANCE_TASK_DAYS));
    const short = (iso: string) => dayLabel(new Date(`${iso}T12:00:00-03:00`));
    return rows.map((r) => ({
      // Con la fecha: al registrar la mantención cambia la próxima fecha y esta tarea se cierra sola.
      dedupeKey: `MANTENCION:${r.id}:${r.due}`,
      title: `${r.state === "overdue" ? "Mantención atrasada" : "Programar mantención"} de ${r.name} (${r.state === "overdue" ? "tocaba" : "toca"} el ${short(r.due!)})`,
      type: "OTHER" as const,
      dueAt: todayDue(r.due! < today ? today : r.due!),
      dueHasTime: false,
      assignedRole: "ADMIN" as const,
    }));
  },

  async DESEMPENO_BAJA({ clinicId, now, today }) {
    let hit = performanceCache.get(clinicId);
    if (!hit || now.getTime() - hit.at > PERFORMANCE_TTL_MS) {
      const r = await getReportes(clinicId, "mes", now);
      hit = { at: now.getTime(), alerts: performanceAlerts(r.kpis, r.prev) };
      performanceCache.set(clinicId, hit);
    }
    return hit.alerts.map((a) => ({
      // Una por indicador: sigue abierta mientras siga bajo y se cierra sola cuando se recupera.
      dedupeKey: `DESEMPENO:${a.key}`,
      title: `Revisar en Reportes · ${a.title}`,
      type: "FOLLOW_UP" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      assignedRole: "ADMIN" as const,
    }));
  },
  async PUBLICAR_REDES({ clinicId, now }) {
    return (await SocialPostsService.due(clinicId, now)).map((p) => ({
      // Con la hora: si se cambia de día, esta se cierra y ese día aparece otra.
      dedupeKey: `REDES:${p.id}:${p.at.toISOString()}`,
      title: p.title,
      type: "OTHER" as const,
      dueAt: p.at,
      dueHasTime: true,
      ...(p.owner ? { assignedToUserId: p.owner } : { assignedRole: "ADMIN" as const }),
    }));
  },
  async STOCK_BAJO({ clinicId, now, today }) {
    const { owner, open } = await syncNotices(clinicId, now);
    return open.map((n) => ({
      // Con el id del aviso: si se repone y meses después vuelve a faltar, es otra tarea.
      dedupeKey: `STOCK:${n.id}`,
      title: `Pedir ${n.name} (${n.text})`,
      type: "OTHER" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      ...(owner ? { assignedToUserId: owner } : { assignedRole: "ADMIN" as const }),
    }));
  },
  async CONTEO_INSUMOS({ clinicId, now }) {
    const due = await countDue(clinicId, now);
    if (!due) return [];
    return [
      {
        dedupeKey: `CONTEO:${due.month}`,
        title: `Contar los insumos de ${monthName(due.month)}`,
        type: "OTHER" as const,
        dueAt: todayDue(chileDateString(now)),
        dueHasTime: false,
        ...(due.owner ? { assignedToUserId: due.owner } : { assignedRole: "ADMIN" as const }),
      },
    ];
  },
  async INSUMO_POR_VENCER({ clinicId, today }) {
    const { expiring } = await InventoryService.alerts(clinicId);
    const short = (iso: string) => dayLabel(new Date(`${iso}T12:00:00-03:00`));
    return expiring.map((l) => ({
      // Por lote: se cierra sola cuando el lote queda en 0 (usado, trasladado o dado de baja).
      dedupeKey: `VENCE:${l.id}:${l.lotCode}`,
      title:
        l.state === "expired"
          ? `Dar de baja ${l.name}${l.lotCode ? ` lote ${l.lotCode}` : ""} (venció el ${short(l.expiresAt)}, ${l.quantity === 1 ? "queda" : "quedan"} ${l.quantity})`
          : `Usar primero ${l.name}${l.lotCode ? ` lote ${l.lotCode}` : ""} (vence el ${short(l.expiresAt)}, ${l.quantity === 1 ? "queda" : "quedan"} ${l.quantity})`,
      type: "OTHER" as const,
      dueAt: todayDue(today),
      dueHasTime: false,
      assignedRole: "ADMIN" as const,
    }));
  },
};

export async function enabledRules(clinicId: string) {
  const rows = await prisma.taskRuleSetting.findMany({ where: { clinicId } });
  return new Map(RULES.map((r) => [r.key, rows.find((x) => x.ruleKey === r.key)?.enabled ?? r.defaultEnabled]));
}

const lastRun = new Map<string, number>();
const SYNC_EVERY_MS = 60_000;

/** Sincroniza las reglas de una sede. Con `force` ignora la pausa de 1 minuto entre corridas. */
export async function syncTaskRules(clinicId: string, opts: { force?: boolean; now?: Date; only?: RuleKey[]; minIntervalMs?: number } = {}) {
  const now = opts.now ?? new Date();
  const last = lastRun.get(clinicId) ?? 0;
  if (!opts.force && now.getTime() - last < (opts.minIntervalMs ?? SYNC_EVERY_MS)) return { skipped: true, created: 0, closed: 0 };
  lastRun.set(clinicId, now.getTime());

  const today = chileDateString(now);
  const enabled = await enabledRules(clinicId);
  let created = 0;
  let closed = 0;

  for (const rule of RULES) {
    if (opts.only && !opts.only.includes(rule.key)) continue;
    const meta = ruleMeta(rule.key)!;
    if (!enabled.get(rule.key)) {
      const r = await prisma.task.updateMany({
        where: { clinicId, ruleKey: rule.key, status: "OPEN" },
        data: { status: "CANCELLED", closedReason: "regla_desactivada", completedAt: now },
      });
      closed += r.count;
      continue;
    }

    let desired: DesiredTask[];
    try {
      desired = await COMPUTE[rule.key]({ clinicId, now, today });
    } catch (error) {
      console.error(`[tareas] la regla ${rule.key} falló`, error);
      continue;
    }
    const keys = desired.map((d) => d.dedupeKey);
    const existing = await prisma.task.findMany({
      where: { clinicId, ruleKey: rule.key, OR: [{ status: "OPEN" }, { dedupeKey: { in: keys } }] },
      select: { id: true, dedupeKey: true, status: true, closedReason: true },
    });

    for (const d of desired) {
      const found = existing.find((e) => e.dedupeKey === d.dedupeKey);
      const data = {
        title: d.title,
        type: d.type,
        dueAt: d.dueAt,
        dueHasTime: d.dueHasTime,
        assignedToUserId: d.assignedToUserId ?? null,
        assignedRole: d.assignedRole ?? null,
        requiredPermission: meta.requiredPermission,
        patientId: d.patientId ?? null,
        appointmentId: d.appointmentId ?? null,
        leadId: d.leadId ?? null,
        paymentId: d.paymentId ?? null,
        clinicalVisitId: d.clinicalVisitId ?? null,
        clinicalRecordId: d.clinicalRecordId ?? null,
        isBatch: Boolean(d.items),
      };
      let taskId: string;
      if (!found) {
        try {
          const t = await prisma.task.create({ data: { ...data, clinicId, origin: "AUTOMATIC", ruleKey: rule.key, dedupeKey: d.dedupeKey, batchAction: d.items ? "CONFIRMAR_CITAS" : null } });
          taskId = t.id;
          created += 1;
        } catch (error) {
          // Otra corrida la creó al mismo tiempo: no se duplica.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
          throw error;
        }
      } else if (found.status === "OPEN" || (found.status === "CANCELLED" && found.closedReason === "regla_desactivada")) {
        await prisma.task.update({ where: { id: found.id }, data: { ...data, status: "OPEN", closedReason: null, completedAt: null } });
        taskId = found.id;
      } else {
        continue; // Alguien la cerró: se respeta.
      }
      if (d.items) await syncItems(taskId, d.items, now);
    }

    // Lo que ya no está pendiente se cierra solo.
    const gone = existing.filter((e) => e.status === "OPEN" && e.dedupeKey && !keys.includes(e.dedupeKey));
    if (gone.length) {
      const r = await prisma.task.updateMany({
        where: { id: { in: gone.map((g) => g.id) }, status: "OPEN" },
        data: { status: "DONE", closedReason: "resuelto", completedAt: now },
      });
      closed += r.count;
    }
  }

  if (created || closed) {
    await AuditService.log("task.auto.sync", "sistema", `clinic=${clinicId} creadas=${created} cerradas=${closed}`).catch(() => undefined);
  }
  return { skipped: false, created, closed };
}

async function syncItems(taskId: string, items: DesiredItem[], now: Date) {
  const current = await prisma.taskItem.findMany({ where: { taskId }, select: { id: true, appointmentId: true, patientId: true, leadId: true, status: true } });
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const found = current.find((c) => (it.appointmentId && c.appointmentId === it.appointmentId) || (!it.appointmentId && it.patientId && c.patientId === it.patientId));
    const status = it.done ? (it.skippedNote ? "SKIPPED" : "DONE") : "PENDING";
    if (!found) {
      await prisma.taskItem.create({
        data: { taskId, label: it.label, position: i, patientId: it.patientId ?? null, appointmentId: it.appointmentId ?? null, leadId: it.leadId ?? null, status, note: it.skippedNote ?? null, doneAt: it.done ? now : null },
      });
    } else if (found.status !== status) {
      await prisma.taskItem.update({ where: { id: found.id }, data: { label: it.label, status, note: it.skippedNote ?? null, doneAt: it.done ? now : null } });
    }
  }
}

/** Para tests: olvidar la última corrida. */
export function resetTaskRulesThrottle() {
  lastRun.clear();
}

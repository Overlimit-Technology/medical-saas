import { Prisma, type TaskType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { MessagingService } from "@/server/messaging/MessagingService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { actionLinkUrl, createActionToken } from "@/server/appointments/actionLink";
import { chileDateString } from "@/lib/chileTime";
import {
  ACTION_LABEL,
  automationInputSchema,
  defaultTaskTitle,
  defaultTaskType,
  describeAutomation,
  fillTitle,
  TRIGGERS,
  type AutomationAction,
  type AutomationConfig,
  type AutomationInput,
  type AutomationTrigger,
} from "@/lib/automations/appointmentAutomations";
import { professionalName } from "@/lib/people/professionalName";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";

/**
 * OP01 · Automatizaciones de citas: «cuando pasa X con una cita → crear una tarea, enviar un mensaje o avisar
 * al equipo». No usa el motor de flujos del CRM (XC08): ese inscribe interesados, actúa en nombre de quien tiene
 * permiso de Interesados y avanza por un lienzo; aquí cada regla mira citas y actúa una vez (D-203).
 *
 * - **Una sola vez por regla y cita**: antes de actuar se inserta `AutomationRun` (único por regla y cita);
 *   si otra corrida llegó primero, no se repite.
 * - **Desde que se enciende**: solo cuenta lo que pasa después de `activeSince` (al crearla o al volver a
 *   encenderla), así una regla nueva no le escribe a pacientes de citas antiguas.
 * - **Sin ciclos**: las acciones no cambian la cita (no confirman, no cancelan), así una regla nunca dispara otra.
 * - **Canales apagados**: el mensaje pasa por el servicio de mensajería; si no hay canal o consentimiento queda
 *   «omitida» con el motivo.
 * - Si la cita se borra, el registro queda con «cita borrada» (la fila no se pierde).
 * - Corre al instante cuando se agenda, cancela, marca inasistencia o atención, y cada 5 minutos por el cron
 *   (`/api/cron/appointment-automations`) para lo que depende del tiempo.
 */

const MAX_PER_RULE = 200;
const LOOKBACK_MS = 7 * 86_400_000;
const HOUR = 3_600_000;
const PREVIEW_DAYS = 7;

const ACTIVE_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;

const hm = (d: Date) => new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(d);
const shortDate = (d: Date) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" }).format(d);
const longDate = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" }).format(d);

export class AutomationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "AutomationError";
  }
}

type Rule = {
  id: string;
  clinicId: string;
  name: string;
  enabled: boolean;
  trigger: string;
  offsetHours: number;
  action: string;
  config: Prisma.JsonValue;
  activeSince: Date;
  createdById: string | null;
};

const apptSelect = {
  id: true,
  clinicId: true,
  patientId: true,
  doctorId: true,
  startAt: true,
  endAt: true,
  status: true,
  patient: { select: { firstName: true, lastName: true } },
  doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
  clinic: { select: { name: true, phone: true } },
} satisfies Prisma.AppointmentSelect;
type Appt = Prisma.AppointmentGetPayload<{ select: typeof apptSelect }>;

const maxDate = (a: Date, b: Date) => (a.getTime() > b.getTime() ? a : b);
const patientShort = (a: Appt) => `${a.patient.firstName} ${a.patient.lastName.split(" ")[0] ?? ""}`.trim();
const doctorLabel = (a: Appt) => professionalName(a.doctor);

/** Qué citas cumplen el disparador de la regla ahora (opcionalmente solo una). */
export function candidateWhere(rule: Pick<Rule, "clinicId" | "trigger" | "offsetHours" | "activeSince">, now: Date, onlyAppointmentId?: string): Prisma.AppointmentWhereInput | null {
  const since = maxDate(rule.activeSince, new Date(now.getTime() - LOOKBACK_MS));
  const off = rule.offsetHours * HOUR;
  const base: Prisma.AppointmentWhereInput = { clinicId: rule.clinicId, ...(onlyAppointmentId ? { id: onlyAppointmentId } : {}) };
  switch (rule.trigger as AutomationTrigger) {
    case "created":
      return { ...base, status: { in: [...ACTIVE_STATUSES] }, createdAt: { gte: since, lte: now } };
    case "before_start":
      // Empieza dentro de X horas, confirmada o no (mismo cuidado con la hora de encendido que «sin confirmar»).
      return { ...base, status: { in: [...ACTIVE_STATUSES] }, startAt: { gt: now, lte: new Date(now.getTime() + off), gte: new Date(rule.activeSince.getTime() + off) } };
    case "unconfirmed_before":
      // Empieza dentro de X horas y sigue sin confirmar; el momento «X horas antes» tiene que ser posterior a encenderla.
      return { ...base, status: "SCHEDULED", startAt: { gt: now, lte: new Date(now.getTime() + off), gte: new Date(rule.activeSince.getTime() + off) } };
    case "cancelled":
      return { ...base, status: "CANCELLED", OR: [{ cancelledAt: { gte: since } }, { cancelledAt: null, updatedAt: { gte: since } }] };
    case "no_show":
      return { ...base, status: "NO_SHOW", updatedAt: { gte: since }, startAt: { gte: new Date(now.getTime() - LOOKBACK_MS) } };
    case "completed":
      // Sin espera, corre apenas se firma, aunque la cita terminara más tarde en la agenda.
      return { ...base, status: "COMPLETED", updatedAt: { gte: since }, endAt: { ...(off ? { lte: new Date(now.getTime() - off) } : {}), gte: new Date(now.getTime() - LOOKBACK_MS - off) } };
    case "payment_pending":
      return { ...base, status: "COMPLETED", paymentStatus: "PENDING", endAt: { lte: new Date(now.getTime() - off), gte: maxDate(new Date(rule.activeSince.getTime() - off), new Date(now.getTime() - 30 * 86_400_000)) } };
    case "consent_unsigned":
    case "consent_link_pending":
      return null; // se resuelven aparte (fichas y enlaces de consentimiento sin firma)
    default:
      return null;
  }
}

/** Citas con un consentimiento (ficha de tipo CONSENT con campo de firma) sin firmar hace más de X horas. */
async function consentCandidates(rule: Rule, now: Date, onlyAppointmentId?: string) {
  const off = rule.offsetHours * HOUR;
  const records = await prisma.clinicalRecord.findMany({
    where: {
      clinicId: rule.clinicId,
      appointmentId: onlyAppointmentId ? onlyAppointmentId : { not: null },
      createdAt: { lte: new Date(now.getTime() - off), gte: maxDate(new Date(rule.activeSince.getTime() - off), new Date(now.getTime() - 60 * 86_400_000)) },
      template: { templateType: "CONSENT", fields: { some: { fieldType: "SIGNATURE" } } },
    },
    // Solo si la firma está: nunca se lee el contenido clínico.
    select: { appointmentId: true, template: { select: { fields: { where: { fieldType: "SIGNATURE" }, select: { id: true } } } }, values: { where: { field: { fieldType: "SIGNATURE" } }, select: { fieldId: true, value: true } } },
    take: MAX_PER_RULE,
  });
  return records
    .filter((r) => r.template.fields.some((f) => !r.values.find((v) => v.fieldId === f.id && v.value.trim())))
    .map((r) => r.appointmentId)
    .filter((id): id is string => Boolean(id));
}

/** Citas con un enlace de consentimiento enviado al paciente (firma a distancia) que sigue sin firmar tras X horas. */
async function consentLinkCandidates(rule: Rule, now: Date, onlyAppointmentId?: string) {
  const off = rule.offsetHours * HOUR;
  const requests = await prisma.consentRequest.findMany({
    where: {
      clinicId: rule.clinicId,
      appointmentId: onlyAppointmentId ? onlyAppointmentId : { not: null },
      status: "PENDING",
      // Un enlace vencido ya no se puede firmar: lo que corresponde es mandar otro, no recordar este.
      expiresAt: { gt: now },
      createdAt: { lte: new Date(now.getTime() - off), gte: maxDate(new Date(rule.activeSince.getTime() - off), new Date(now.getTime() - 30 * 86_400_000)) },
    },
    select: { appointmentId: true },
    orderBy: { createdAt: "asc" },
    take: MAX_PER_RULE,
  });
  return requests.map((r) => r.appointmentId).filter((id): id is string => Boolean(id));
}

async function candidates(rule: Rule, now: Date, onlyAppointmentId?: string): Promise<Appt[]> {
  if (rule.trigger === "consent_unsigned" || rule.trigger === "consent_link_pending") {
    const found = rule.trigger === "consent_unsigned" ? await consentCandidates(rule, now, onlyAppointmentId) : await consentLinkCandidates(rule, now, onlyAppointmentId);
    const ids = Array.from(new Set(found));
    if (!ids.length) return [];
    return prisma.appointment.findMany({ where: { id: { in: ids }, clinicId: rule.clinicId }, select: apptSelect });
  }
  const where = candidateWhere(rule, now, onlyAppointmentId);
  if (!where) return [];
  return prisma.appointment.findMany({ where: { ...where, automationRuns: { none: { automationId: rule.id } } }, select: apptSelect, orderBy: { startAt: "asc" }, take: MAX_PER_RULE });
}

async function runAction(rule: Rule, appt: Appt): Promise<{ status: "DONE" | "SKIPPED"; detail: string; taskId?: string }> {
  const config = (rule.config ?? {}) as AutomationConfig;
  const vars = { paciente: patientShort(appt), fecha: shortDate(appt.startAt), hora: hm(appt.startAt), profesional: doctorLabel(appt) };
  if (rule.action === "task") {
    const title = fillTitle(config.title?.trim() || defaultTaskTitle(rule.trigger as AutomationTrigger), vars).slice(0, 200);
    const assign = config.assign ?? "SECRETARY";
    const task = await prisma.task.create({
      data: {
        clinicId: rule.clinicId,
        title,
        type: (config.taskType ?? defaultTaskType(rule.trigger as AutomationTrigger)) as TaskType,
        origin: "AUTOMATIC",
        ruleKey: `AUTO:${rule.id}`,
        dedupeKey: `AUTO:${rule.id}:${appt.id}`,
        dueAt: new Date(Date.now() + Math.max(0, config.dueHours ?? 0) * HOUR),
        dueHasTime: true,
        assignedToUserId: assign === "doctor" ? appt.doctorId : null,
        assignedRole: assign === "ADMIN" || assign === "SECRETARY" ? assign : null,
        requiredPermission: "AGENDA",
        patientId: appt.patientId,
        appointmentId: appt.id,
      },
      select: { id: true },
    });
    return { status: "DONE", detail: `Tarea creada: ${title}`, taskId: task.id };
  }
  if (rule.action === "message") {
    const template = config.template ?? "recordatorio_cita";
    const clinicName = appt.clinic.name || "tu clínica";
    const variables =
      template === "cita_cancelada"
        ? [appt.patient.firstName, clinicName, longDate(appt.startAt), hm(appt.startAt), appt.clinic.phone || "la sede"]
        : [
            appt.patient.firstName,
            clinicName,
            longDate(appt.startAt),
            hm(appt.startAt),
            doctorLabel(appt),
            actionLinkUrl(createActionToken({ c: appt.clinicId, p: appt.patientId, d: chileDateString(appt.startAt), exp: Math.floor(appt.startAt.getTime() / 1000) })),
          ];
    const r = await MessagingService.send({ clinicId: appt.clinicId, patientId: appt.patientId, channel: "auto", template, variables, purpose: "automatizacion" });
    if (r.status === "FAILED") throw new Error(r.reason ?? "No se pudo enviar el mensaje.");
    if (r.status === "SKIPPED") return { status: "SKIPPED", detail: `Mensaje no enviado: ${r.reason ?? "sin canal disponible"}` };
    return { status: "DONE", detail: r.status === "QUEUED" ? `Mensaje en cola (${r.channel})` : `Mensaje enviado (${r.channel})` };
  }
  if (rule.action === "consent") {
    // F-004 · Pide la firma a distancia de lo que exige la cita y aún no está firmado ni enviado.
    if (!rule.createdById) throw new Error("La regla no tiene a nadie a cargo: vuelve a guardarla.");
    const { items } = await ConsentRequestService.forAppointment(appt.clinicId, appt.id);
    if (!items.length) return { status: "SKIPPED", detail: "La cita no pide consentimientos." };
    const missing = items.filter((i) => i.status === "missing");
    if (!missing.length) return { status: "SKIPPED", detail: "Los consentimientos de la cita ya están firmados o enviados." };
    const sent: string[] = [];
    const failed: string[] = [];
    for (const item of missing) {
      const r = await ConsentRequestService.create({
        clinicId: appt.clinicId,
        patientId: appt.patientId,
        appointmentId: appt.id,
        templateId: item.templateId,
        channel: "LINK",
        send: true,
        actor: { userId: rule.createdById, role: "ADMIN" },
      });
      if (r.sent) sent.push(`«${item.title}» por ${r.sent === "whatsapp" ? "WhatsApp" : "correo"}`);
      else failed.push(`«${item.title}»${r.sendError ? ` (${r.sendError})` : ""}`);
    }
    if (!sent.length) return { status: "SKIPPED", detail: `Enlace creado pero no enviado: ${failed.join(", ")}. Recepción puede copiarlo desde la cita.` };
    return { status: "DONE", detail: `Enviado ${sent.join(", ")}${failed.length ? `; sin enviar: ${failed.join(", ")}` : ""}` };
  }
  if (rule.action === "alert") {
    if (!rule.createdById) throw new Error("La regla no tiene a nadie a cargo: vuelve a guardarla.");
    const roles = config.roles?.length ? config.roles : ["SECRETARY"];
    await InternalAlertsService.createAndDispatch({
      origin: "automatizacion",
      clinicId: appt.clinicId,
      actorUserId: rule.createdById,
      actorRole: "ADMIN",
      title: rule.name.slice(0, 120),
      message: `${vars.paciente} · ${vars.fecha} ${vars.hora} · ${vars.profesional}`,
      doctorId: roles.includes("DOCTOR") ? appt.doctorId : null,
      targetRoles: roles.filter((r) => r !== "DOCTOR") as Array<"ADMIN" | "SECRETARY">,
      referenceType: "APPOINTMENT",
      referenceId: appt.id,
      includeActor: false,
      dispatchEmail: false,
    });
    return { status: "DONE", detail: `Aviso enviado a ${roles.map((r) => (r === "ADMIN" ? "administración" : r === "SECRETARY" ? "recepción" : "el profesional")).join(", ")}` };
  }
  throw new Error(`Acción desconocida: ${rule.action}`);
}

/** Ejecuta la regla para una cita, una sola vez (el índice único de AutomationRun lo asegura). */
async function execute(rule: Rule, appt: Appt) {
  let runId: string;
  try {
    runId = (await prisma.automationRun.create({ data: { clinicId: rule.clinicId, automationId: rule.id, appointmentId: appt.id, status: "RUNNING" }, select: { id: true } })).id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "dup" as const;
    throw error;
  }
  try {
    const r = await runAction(rule, appt);
    await prisma.automationRun.update({ where: { id: runId }, data: { status: r.status, detail: r.detail, taskId: r.taskId ?? null } });
    return r.status;
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Error desconocido";
    await prisma.automationRun.update({ where: { id: runId }, data: { status: "FAILED", detail: msg.slice(0, 300) } });
    return "FAILED" as const;
  }
}

export class AppointmentAutomationService {
  static async list(clinicId: string) {
    const rules = await prisma.appointmentAutomation.findMany({ where: { clinicId }, orderBy: { createdAt: "asc" } });
    const counts = await prisma.automationRun.groupBy({ by: ["automationId", "status"], _count: { _all: true }, where: { clinicId, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return rules.map((r) => ({
      id: r.id,
      name: r.name,
      enabled: r.enabled,
      trigger: r.trigger,
      offsetHours: r.offsetHours,
      action: r.action,
      config: r.config as AutomationConfig,
      summary: describeAutomation({ trigger: r.trigger as AutomationTrigger, offsetHours: r.offsetHours, action: r.action as AutomationAction, config: r.config as AutomationConfig }),
      runs30d: Object.fromEntries(counts.filter((c) => c.automationId === r.id).map((c) => [c.status, c._count._all])) as Record<string, number>,
    }));
  }

  /**
   * Vista previa sin guardar ni actuar: con qué citas se habría activado la regla en los últimos 7 días y cómo
   * se vería la tarea o el aviso con la primera. Solo lee; no crea registros ni manda mensajes.
   */
  static async preview(clinicId: string, input: AutomationInput, now = new Date()) {
    const raw = (input ?? {}) as Partial<AutomationInput>;
    const data = automationInputSchema.parse({ ...raw, name: raw.name?.toString().trim() || "Vista previa" });
    const rule: Rule = {
      id: "vista-previa",
      clinicId,
      name: data.name,
      enabled: true,
      trigger: data.trigger,
      offsetHours: data.offsetHours,
      action: data.action,
      config: data.config as Prisma.JsonValue,
      activeSince: new Date(now.getTime() - PREVIEW_DAYS * 86_400_000),
      createdById: null,
    };
    const found = (await candidates(rule, now)).sort((x, y) => x.startAt.getTime() - y.startAt.getTime());
    const first = found[0];
    const vars = first ? { paciente: patientShort(first), fecha: shortDate(first.startAt), hora: hm(first.startAt), profesional: doctorLabel(first) } : null;
    let example: string | null = null;
    if (vars && data.action === "task") example = `Tarea: ${fillTitle(data.config.title?.trim() || defaultTaskTitle(data.trigger), vars).slice(0, 200)}`;
    if (vars && data.action === "consent") example = `Enlace de firma a ${vars.paciente} para los consentimientos que pida su cita del ${vars.fecha} y que aún no firme.`;
    if (vars && data.action === "alert") example = `Aviso «${data.name}»: ${vars.paciente} · ${vars.fecha} ${vars.hora} · ${vars.profesional}`;
    if (vars && data.action === "message") example = `Mensaje «${data.config.template === "cita_cancelada" ? "Cita cancelada" : "Recordatorio de cita"}» a ${vars.paciente}, si tiene canal y consentimiento.`;
    return {
      days: PREVIEW_DAYS,
      count: found.length,
      capped: found.length >= MAX_PER_RULE,
      summary: describeAutomation({ trigger: data.trigger, offsetHours: data.offsetHours, action: data.action, config: data.config }),
      sample: found.slice(0, 5).map((x) => ({ patient: patientShort(x), startAt: x.startAt.toISOString(), professional: doctorLabel(x) })),
      example,
    };
  }

  static async create(clinicId: string, input: AutomationInput, actorId: string) {
    const data = automationInputSchema.parse(input);
    const rule = await prisma.appointmentAutomation.create({
      data: { clinicId, name: data.name, trigger: data.trigger, offsetHours: data.offsetHours, action: data.action, config: data.config as Prisma.InputJsonValue, enabled: true, activeSince: new Date(), createdById: actorId },
    });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "automation_created", entityType: "automation", entityId: rule.id, summary: `Creó la automatización «${data.name}» (${TRIGGERS[data.trigger].label} → ${ACTION_LABEL[data.action]})` });
    return rule;
  }

  static async update(clinicId: string, id: string, input: Partial<AutomationInput> & { enabled?: boolean }, actorId: string) {
    const cur = await prisma.appointmentAutomation.findFirst({ where: { id, clinicId } });
    if (!cur) throw new AutomationError("No encontramos esa automatización.", 404);
    const merged = automationInputSchema.parse({
      name: input.name ?? cur.name,
      trigger: input.trigger ?? cur.trigger,
      offsetHours: input.offsetHours ?? cur.offsetHours,
      action: input.action ?? cur.action,
      config: input.config ?? cur.config,
    });
    const turningOn = input.enabled === true && !cur.enabled;
    const changedWhen = merged.trigger !== cur.trigger || merged.offsetHours !== cur.offsetHours;
    const rule = await prisma.appointmentAutomation.update({
      where: { id },
      data: {
        ...merged,
        config: merged.config as Prisma.InputJsonValue,
        enabled: input.enabled ?? cur.enabled,
        // Al volver a encenderla o cambiar el «cuándo», cuenta desde ahora: no se pone al día con lo pasado.
        ...(turningOn || changedWhen ? { activeSince: new Date() } : {}),
        // Quien la edita pasa a ser quien firma los avisos internos.
        createdById: actorId,
      },
    });
    const what = input.enabled === undefined ? "Editó" : input.enabled ? "Encendió" : "Apagó";
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "automation_updated", entityType: "automation", entityId: id, summary: `${what} la automatización «${rule.name}»` });
    return rule;
  }

  static async remove(clinicId: string, id: string, actorId: string) {
    const cur = await prisma.appointmentAutomation.findFirst({ where: { id, clinicId }, select: { name: true } });
    if (!cur) throw new AutomationError("No encontramos esa automatización.", 404);
    await prisma.appointmentAutomation.delete({ where: { id } });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "automation_removed", entityType: "automation", entityId: id, summary: `Borró la automatización «${cur.name}»` });
  }

  /** Registro de ejecuciones de una regla (panel lateral). Solo nombre corto del paciente: nada clínico. */
  static async runs(clinicId: string, id: string, take = 50) {
    const rule = await prisma.appointmentAutomation.findFirst({ where: { id, clinicId }, select: { id: true } });
    if (!rule) throw new AutomationError("No encontramos esa automatización.", 404);
    const rows = await prisma.automationRun.findMany({
      where: { automationId: id },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, status: true, detail: true, createdAt: true, taskId: true, appointmentId: true, appointment: { select: { startAt: true, patient: { select: { firstName: true, lastName: true } } } } },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      detail: r.detail,
      createdAt: r.createdAt,
      taskId: r.taskId,
      appointmentId: r.appointmentId,
      appointment: r.appointment
        ? { startAt: r.appointment.startAt, patient: `${r.appointment.patient.firstName} ${r.appointment.patient.lastName.split(" ")[0] ?? ""}`.trim() }
        : null,
    }));
  }

  /** Revisa las reglas encendidas (de una sede o de todas) y actúa sobre las citas que corresponda. */
  static async sweep(opts: { clinicId?: string; now?: Date; onlyAppointmentId?: string; triggers?: AutomationTrigger[] } = {}) {
    const now = opts.now ?? new Date();
    const rules = await prisma.appointmentAutomation.findMany({
      where: { enabled: true, ...(opts.clinicId ? { clinicId: opts.clinicId } : {}), ...(opts.triggers ? { trigger: { in: opts.triggers } } : {}) },
    });
    const out = { rules: rules.length, done: 0, skipped: 0, failed: 0 };
    for (const rule of rules) {
      let list: Appt[];
      try {
        list = await candidates(rule, now, opts.onlyAppointmentId);
      } catch (error) {
        console.error(`[automatizaciones] la regla ${rule.id} falló al buscar citas`, error);
        out.failed += 1;
        continue;
      }
      for (const appt of list) {
        const r = await execute(rule, appt);
        if (r === "DONE") out.done += 1;
        else if (r === "SKIPPED") out.skipped += 1;
        else if (r === "FAILED") out.failed += 1;
      }
    }
    return out;
  }

  /**
   * Al agendar, cancelar o marcar una cita: corre al instante las reglas que no dependen del tiempo.
   * Nunca rompe la operación de la agenda (los errores quedan en la consola y el cron lo reintenta).
   */
  static async onAppointmentChange(clinicId: string, appointmentId: string) {
    try {
      const has = await prisma.appointmentAutomation.count({ where: { clinicId, enabled: true } });
      if (!has) return;
      await this.sweep({ clinicId, onlyAppointmentId: appointmentId, triggers: ["created", "cancelled", "no_show", "completed"] });
    } catch (error) {
      console.error("[automatizaciones] no se pudo correr al cambiar la cita", error);
    }
  }
}

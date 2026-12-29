import { prisma } from "@/lib/prisma";
import { chileDateString, formatChile } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";
import { VideoCallService } from "@/server/video/VideoCallService";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { BookingService, SLOT_TRANSACTION, type BookingSlot } from "@/server/booking/BookingService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { ResourceService } from "@/server/resources/ResourceService";
import { WaitlistService } from "@/server/waitlist/WaitlistService";

/**
 * PA15 · Autogestión de citas: las reglas que comparten el enlace del recordatorio (`/cita/<token>`, PA02),
 * el enlace personal (`/enlace/<token>`) y el portal del paciente (F-015). El paciente puede confirmar hasta que empieza la cita, cancelar hasta
 * `selfServiceCancelHours` antes y cambiar de hora hasta `selfServiceRescheduleHours` antes, a una hora libre del
 * mismo profesional (u otro si la sede lo permite). El cambio usa el mismo cálculo de horas que la reserva online
 * (horario de la sede, vacaciones, eventos, boxes y choques) y se hace bajo el mismo candado por sede.
 */
export type SelfServiceVia = "whatsapp" | "email" | "link" | "portal";
export type SelfServiceAction = "confirm" | "cancel" | "reschedule";
export type SelfServiceRules = { cancelHours: number; rescheduleHours: number; otherProfessional: boolean };

export class SelfServiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "SelfServiceError";
  }
}

export const VIA_LABEL: Record<string, string> = { whatsapp: "WhatsApp", email: "correo", link: "el enlace", portal: "el portal", reception: "recepción" };
const ACTIVE = ["SCHEDULED", "CONFIRMED"] as const;
const clampHours = (n: number | null | undefined, fallback: number) => (typeof n === "number" && n >= 0 && n <= 168 ? n : fallback);

export async function selfServiceRules(clinicId: string): Promise<SelfServiceRules> {
  const s = await prisma.clinicSettings.findUnique({
    where: { clinicId },
    select: { selfServiceCancelHours: true, selfServiceRescheduleHours: true, allowRescheduleToOtherProfessional: true },
  });
  return {
    cancelHours: clampHours(s?.selfServiceCancelHours, 2),
    rescheduleHours: clampHours(s?.selfServiceRescheduleHours, 2),
    otherProfessional: s?.allowRescheduleToOtherProfessional ?? false,
  };
}

/** Regla pura de plazos: qué puede hacer el paciente con una cita ahora. */
export function allowedActions(appt: { status: string; startAt: Date }, rules: SelfServiceRules, now: Date) {
  const active = (ACTIVE as readonly string[]).includes(appt.status) && appt.startAt > now;
  const hoursLeft = (appt.startAt.getTime() - now.getTime()) / 3_600_000;
  return {
    confirm: active,
    cancel: active && hoursLeft >= rules.cancelHours,
    reschedule: active && hoursLeft >= rules.rescheduleHours,
  };
}

export function deadlineMessage(action: "cancel" | "reschedule", rules: SelfServiceRules) {
  const h = action === "cancel" ? rules.cancelHours : rules.rescheduleHours;
  const what = action === "cancel" ? "cancelar" : "cambiar la hora";
  return `Para ${what} con menos de ${h} ${h === 1 ? "hora" : "horas"} de anticipación, escríbenos o llámanos.`;
}

type Scope = { clinicId: string; patientId: string };
type Meta = { ip?: string | null; userAgent?: string | null };

async function loadOwned(scope: Scope, appointmentId: string) {
  const appt = await prisma.appointment.findFirst({
    where: { id: appointmentId, clinicId: scope.clinicId, patientId: scope.patientId },
    select: {
      id: true,
      status: true,
      startAt: true,
      endAt: true,
      doctorId: true,
      boxId: true,
      treatmentId: true,
      treatmentPlanId: true,
      patient: { select: { firstName: true, lastName: true } },
      doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
    },
  });
  if (!appt) throw new SelfServiceError("No encontramos esa cita.", 404);
  return appt;
}

function assertAllowed(appt: { status: string; startAt: Date }, action: SelfServiceAction, rules: SelfServiceRules, now: Date) {
  const allowed = allowedActions(appt, rules, now);
  if (allowed[action]) return;
  if (appt.status === "CANCELLED") throw new SelfServiceError("Esta cita ya está cancelada.", 409);
  if (!allowed.confirm) throw new SelfServiceError("Esta cita ya no se puede cambiar por tu cuenta. Escríbenos o llámanos.", 409);
  throw new SelfServiceError(deadlineMessage(action === "cancel" ? "cancel" : "reschedule", rules), 400);
}

const doctorName = (d: { profile: { firstName: string; lastName: string } | null }) =>
  [d.profile?.firstName ?? "", d.profile?.lastName ?? ""].join(" ").trim() || "Profesional";

/** Alerta interna a recepción (OP09). Nunca rompe la acción del paciente. */
async function alertReception(input: { clinicId: string; doctorId: string; appointmentId: string; type: "APPOINTMENT_CANCELLED" | "APPOINTMENT_RESCHEDULED"; title: string; message: string; origin: string }) {
  try {
    const actor = await prisma.user.findFirst({
      where: { status: "ACTIVE", role: { in: ["ADMIN", "SECRETARY"] }, clinicMemberships: { some: { clinicId: input.clinicId, status: "ACTIVE" } } },
      select: { id: true, role: true },
      orderBy: { createdAt: "asc" },
    });
    if (!actor) return;
    await InternalAlertsService.createAndDispatch({
      origin: input.origin,
      clinicId: input.clinicId,
      actorUserId: actor.id,
      actorRole: actor.role,
      doctorId: input.doctorId,
      eventType: input.type,
      title: input.title,
      message: input.message,
      referenceType: "APPOINTMENT",
      referenceId: input.appointmentId,
      dispatchEmail: false,
    });
  } catch {
    // La acción del paciente ya quedó guardada.
  }
}

export const SelfService = {
  async confirm(scope: Scope, appointmentId: string, via: SelfServiceVia, meta: Meta = {}, now = new Date()) {
    const rules = await selfServiceRules(scope.clinicId);
    const appt = await loadOwned(scope, appointmentId);
    assertAllowed(appt, "confirm", rules, now);
    if (appt.status === "CONFIRMED") return { status: "CONFIRMED" as const, changed: false, via };
    const r = await prisma.appointment.updateMany({ where: { id: appt.id, status: "SCHEDULED" }, data: { status: "CONFIRMED", confirmedAt: now, confirmedVia: via } });
    if (!r.count) throw new SelfServiceError("La cita cambió recién. Vuelve a cargar la página.", 409);
    await AuditService.record({
      clinicId: scope.clinicId,
      actorId: null,
      actorName: "Paciente",
      module: "agenda",
      action: "appointment_confirmed_by_patient",
      entityType: "appointment",
      entityId: appt.id,
      summary: `Confirmó por ${VIA_LABEL[via]}`,
      detail: `via=${via}`,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await publish(scope.clinicId, "appointments", appt.id);
    return { status: "CONFIRMED" as const, changed: true, via };
  },

  async cancel(scope: Scope, appointmentId: string, via: SelfServiceVia, meta: Meta & { origin?: string } = {}, now = new Date()) {
    const rules = await selfServiceRules(scope.clinicId);
    const appt = await loadOwned(scope, appointmentId);
    assertAllowed(appt, "cancel", rules, now);
    const r = await prisma.appointment.updateMany({
      where: { id: appt.id, status: { in: [...ACTIVE] }, startAt: { gt: now } },
      data: { status: "CANCELLED", cancelledAt: now, cancelledVia: via },
    });
    if (!r.count) throw new SelfServiceError("La cita cambió recién. Vuelve a cargar la página.", 409);
    if (appt.treatmentPlanId) await AppointmentsService.syncTreatmentPlanStatus(appt.treatmentPlanId).catch(() => undefined);
    await AuditService.record({
      clinicId: scope.clinicId,
      actorId: null,
      actorName: "Paciente",
      module: "agenda",
      action: "appointment_cancelled_by_patient",
      entityType: "appointment",
      entityId: appt.id,
      summary: `Canceló por ${VIA_LABEL[via]}`,
      detail: `via=${via}`,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await publish(scope.clinicId, "appointments", appt.id);
    await alertReception({
      clinicId: scope.clinicId,
      doctorId: appt.doctorId,
      appointmentId: appt.id,
      type: "APPOINTMENT_CANCELLED",
      title: "Un paciente canceló su cita",
      message: `${appt.patient.firstName} ${appt.patient.lastName} canceló por ${VIA_LABEL[via]} su cita del ${formatChile(appt.startAt, "full")} con ${doctorName(appt.doctor)}. La hora quedó libre.`,
      origin: meta.origin ?? "",
    });
    // PA16: la hora queda libre y se ofrece a la lista de espera.
    await WaitlistService.onSlotFreed({ clinicId: scope.clinicId, doctorId: appt.doctorId, startAt: appt.startAt, endAt: appt.endAt });
    return { status: "CANCELLED" as const, changed: true, via };
  },

  /** Horas libres para mover la cita (mismo profesional, u otro que atienda lo mismo si la sede lo permite). */
  async slots(scope: Scope, appointmentId: string, options: { fromDate?: string; days?: number; doctorId?: string | null } = {}, now = new Date()) {
    const rules = await selfServiceRules(scope.clinicId);
    const appt = await loadOwned(scope, appointmentId);
    assertAllowed(appt, "reschedule", rules, now);
    const doctorId = rules.otherProfessional ? options.doctorId || null : appt.doctorId;
    const clinic = await BookingService.clinicById(scope.clinicId);
    const durationMinutes = Math.max(5, Math.round((appt.endAt.getTime() - appt.startAt.getTime()) / 60_000));
    const area = rules.otherProfessional ? (await BookingService.areaOfDoctor(appt.doctorId)).key : null;
    const slots = await BookingService.computeSlots(prisma, clinic, {
      doctorId,
      area,
      fromDate: options.fromDate ?? chileDateString(now),
      days: options.days ?? 7,
      excludeAppointmentId: appt.id,
      durationMinutes,
    });
    const need = await ResourceService.needOf(prisma, appt);
    const plan = slots.length ? await ResourceService.planner(prisma, scope.clinicId, [need], new Date(slots[0].startAt), new Date(Math.max(...slots.map((s) => Date.parse(s.endAt)))), appt.id) : null;
    const doctors = area ? (await BookingService.listDoctors(scope.clinicId)).filter((d) => d.area.key === area) : [];
    return {
      currentStartAt: appt.startAt.toISOString(),
      currentDoctorId: appt.doctorId,
      otherProfessional: rules.otherProfessional,
      doctors: doctors.map((d) => ({ id: d.id, name: d.name })),
      slots: slots
        .filter((s) => (s.startAt !== appt.startAt.toISOString() || s.doctorId !== appt.doctorId) && plan?.(need, new Date(s.startAt), new Date(s.endAt)))
        .map(({ boxId: _box, ...s }) => s),
    };
  },

  async reschedule(
    scope: Scope,
    appointmentId: string,
    input: { newStartAt: string; doctorId?: string | null },
    via: SelfServiceVia,
    meta: Meta & { origin?: string } = {},
    now = new Date(),
  ) {
    const rules = await selfServiceRules(scope.clinicId);
    const newStart = new Date(input.newStartAt);
    if (Number.isNaN(newStart.getTime())) throw new SelfServiceError("La hora elegida no es válida.");
    const clinic = await BookingService.clinicById(scope.clinicId);

    const result = await prisma.$transaction(async (tx) => {
      // El mismo candado que la reserva online: nadie toma la hora entre la revisión y el cambio.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${scope.clinicId}`}))::text AS locked`;
      const appt = await tx.appointment.findFirst({
        where: { id: appointmentId, clinicId: scope.clinicId, patientId: scope.patientId },
        select: { id: true, status: true, startAt: true, endAt: true, doctorId: true, boxId: true, treatmentId: true, videoLink: true },
      });
      if (!appt) throw new SelfServiceError("No encontramos esa cita.", 404);
      assertAllowed(appt, "reschedule", rules, now);

      const doctorId = rules.otherProfessional && input.doctorId ? input.doctorId : appt.doctorId;
      if (!rules.otherProfessional && input.doctorId && input.doctorId !== appt.doctorId) {
        throw new SelfServiceError("Esta sede no permite cambiar de profesional por tu cuenta. Elige una hora con el mismo profesional o llama a la clínica.");
      }
      if (doctorId !== appt.doctorId) {
        const [from, to] = [await BookingService.areaOfDoctor(appt.doctorId, tx), await BookingService.areaOfDoctor(doctorId, tx)];
        if (from.key !== to.key) throw new SelfServiceError(`Elige a alguien de ${from.name}, o llama a la clínica para cambiar de atención.`);
      }
      // PA08: si era con el enlace fijo de esa persona, pasa al de quien la toma.
      const videoLink = await VideoCallService.linkFor({ clinicId: scope.clinicId, doctorId, current: appt }, tx).catch(() => {
        throw new SelfServiceError("Esa persona no atiende por videollamada. Elige a otra, o llama a la clínica.");
      });
      const durationMs = appt.endAt.getTime() - appt.startAt.getTime();
      const newEnd = new Date(newStart.getTime() + durationMs);
      const slots = await BookingService.computeSlots(tx as never, clinic, {
        doctorId,
        fromDate: chileDateString(newStart),
        days: 1,
        excludeAppointmentId: appt.id,
        durationMinutes: Math.round(durationMs / 60_000),
        boxId: appt.boxId,
      });
      const slot: BookingSlot | undefined = slots.find((s) => s.startAt === newStart.toISOString() && s.doctorId === doctorId);
      if (!slot) throw new SelfServiceError("Esa hora se acaba de ocupar. Elige otra.", 409);

      // El paciente no puede quedar con dos citas a la vez.
      const clash = await tx.appointment.findFirst({
        where: { clinicId: scope.clinicId, patientId: scope.patientId, id: { not: appt.id }, status: { in: [...ACTIVE] }, startAt: { lt: newEnd }, endAt: { gt: newStart } },
        select: { id: true },
      });
      if (clash) throw new SelfServiceError("Ya tienes otra cita a esa hora.", 409);

      // F-011: sus salas y equipos también tienen que estar libres a la hora nueva.
      const resources = await ResourceService.resolve(tx, { clinicId: scope.clinicId, startAt: newStart, endAt: newEnd, ...(await ResourceService.needOf(tx, appt)), excludeAppointmentId: appt.id });
      if (!resources.ok) throw new SelfServiceError("Esa hora se acaba de ocupar. Elige otra.", 409);

      const updated = await tx.appointment.updateMany({
        where: { id: appt.id, status: { in: [...ACTIVE] }, startAt: appt.startAt },
        data: {
          startAt: newStart,
          endAt: newEnd,
          doctorId,
          // El mismo box si está libre; si no, el primero libre.
          boxId: slot.boxId!,
          videoLink,
          // La eligió el propio paciente: queda confirmada; el recordatorio se vuelve a enviar para la hora nueva.
          status: "CONFIRMED",
          confirmedAt: now,
          confirmedVia: via,
          rescheduledAt: now,
          rescheduledVia: via,
          reminderSentAt: null,
        },
      });
      if (!updated.count) throw new SelfServiceError("La cita cambió recién. Vuelve a cargar la página.", 409);
      await ResourceService.setForAppointment(tx, appt.id, resources.resourceIds);
      return { before: appt, doctorId, newStart, newEnd };
    }, SLOT_TRANSACTION);

    const after = await prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      select: { patient: { select: { firstName: true, lastName: true } }, doctor: { select: { profile: { select: { firstName: true, lastName: true } } } } },
    });
    const from = formatChile(result.before.startAt, "full");
    const to = formatChile(result.newStart, "full");
    await AuditService.record({
      clinicId: scope.clinicId,
      actorId: null,
      actorName: "Paciente",
      module: "agenda",
      action: "appointment_rescheduled_by_patient",
      entityType: "appointment",
      entityId: appointmentId,
      summary: `Reagendada por el paciente (${VIA_LABEL[via]}): de ${from} a ${to}`,
      detail: `via=${via} doctor=${result.before.doctorId}->${result.doctorId}`,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await publish(scope.clinicId, "appointments", appointmentId);
    await alertReception({
      clinicId: scope.clinicId,
      doctorId: result.doctorId,
      appointmentId,
      type: "APPOINTMENT_RESCHEDULED",
      title: "Un paciente cambió su hora",
      message: `${after.patient.firstName} ${after.patient.lastName} movió su cita del ${from} al ${to} con ${doctorName(after.doctor)}. La hora anterior quedó libre.`,
      origin: meta.origin ?? "",
    });
    // PA16: la hora anterior queda libre y se ofrece a la lista de espera.
    await WaitlistService.onSlotFreed({ clinicId: scope.clinicId, doctorId: result.before.doctorId, startAt: result.before.startAt, endAt: result.before.endAt });
    return { status: "CONFIRMED" as const, changed: true, via, startAt: result.newStart.toISOString(), endAt: result.newEnd.toISOString(), doctorId: result.doctorId };
  },
};

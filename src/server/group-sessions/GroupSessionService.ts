import { prisma } from "@/lib/prisma";
import { formatChile } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";
import { MessagingService } from "@/server/messaging/MessagingService";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { VacationsService } from "@/server/vacations/VacationsService";
import { HolidayService } from "@/server/holidays/HolidayService";
import { EventsService } from "@/server/events/EventsService";

/**
 * PA17 · Sesiones grupales. La sesión es un bloque de la agenda (profesional, box y hora) con cupo N; cada
 * participante es una cita propia con `groupSessionId`, así el recordatorio, la llegada, el cobro y la atención
 * funcionan igual que en una cita individual. La sesión ocupa al profesional y al box aunque no tenga inscritos.
 */
export class GroupSessionError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "GroupSessionError";
  }
}

const ACTIVE = ["SCHEDULED", "CONFIRMED"] as const;
/** Inscritos que ocupan cupo (los cancelados no; los que llegaron, se atendieron o no vinieron sí). */
const TAKES_SEAT = ["SCHEDULED", "CONFIRMED", "COMPLETED", "NO_SHOW"] as const;
const MAX_CAPACITY = 50;
const longDate = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" }).format(d);
const hm = (d: Date) => formatChile(d, "time");

export type GroupSessionInput = {
  clinicId: string;
  title: string;
  doctorId: string;
  boxId: string;
  treatmentId?: string | null;
  startAt: Date;
  endAt: Date;
  capacity: number;
  notes?: string | null;
  /** F-017: los cupos libres se ofrecen en la reserva online. */
  onlineBooking?: boolean;
};

/** Regla pura: cupos que quedan. */
export function seatsLeft(capacity: number, participants: Array<{ status: string }>) {
  return Math.max(0, capacity - participants.filter((p) => (TAKES_SEAT as readonly string[]).includes(p.status)).length);
}

async function assertSlotFree(input: Omit<GroupSessionInput, "title" | "capacity">, excludeSessionId?: string) {
  if (!(input.endAt > input.startAt)) throw new GroupSessionError("La hora de término debe ser posterior al inicio.");
  const [doctor, box] = await Promise.all([
    prisma.user.findFirst({ where: { id: input.doctorId, clinicMemberships: { some: { clinicId: input.clinicId, status: "ACTIVE" } } }, select: { id: true } }),
    prisma.box.findFirst({ where: { id: input.boxId, clinicId: input.clinicId, isActive: true }, select: { id: true } }),
  ]);
  if (!doctor) throw new GroupSessionError("Profesional no encontrado en la sede.", 404);
  if (!box) throw new GroupSessionError("Box no encontrado en la sede.", 404);
  const overlap = { startAt: { lt: input.endAt }, endAt: { gt: input.startAt } };
  const [appt, other, events] = await Promise.all([
    prisma.appointment.findFirst({
      where: {
        clinicId: input.clinicId,
        status: { in: [...ACTIVE] },
        ...overlap,
        OR: [{ doctorId: input.doctorId }, { boxId: input.boxId }],
        ...(excludeSessionId ? { AND: [{ OR: [{ groupSessionId: null }, { groupSessionId: { not: excludeSessionId } }] }] } : {}),
      },
      select: { startAt: true, endAt: true },
    }),
    prisma.groupSession.findFirst({
      where: { clinicId: input.clinicId, status: "ACTIVE", ...overlap, OR: [{ doctorId: input.doctorId }, { boxId: input.boxId }], ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}) },
      select: { title: true },
    }),
    EventsService.busyIntervals(prisma as never, input.clinicId, input.startAt, input.endAt),
  ]);
  if (appt) throw new GroupSessionError(`Conflicto de agenda: el profesional o el box ya tienen una cita de ${hm(appt.startAt)} a ${hm(appt.endAt)}.`, 409);
  if (other) throw new GroupSessionError(`Conflicto de agenda: choca con la sesión grupal «${other.title}».`, 409);
  if (events.some((e) => e.hostId === input.doctorId || e.boxId === input.boxId)) throw new GroupSessionError("Conflicto de agenda: hay un evento de la clínica a esa hora.", 409);
  try {
    await VacationsService.assertNotOnVacation(input.clinicId, input.doctorId, input.startAt);
    await HolidayService.assertOpen(input.clinicId, input.startAt);
  } catch (e) {
    throw new GroupSessionError(e instanceof Error ? e.message : "Ese horario no está disponible.", 409);
  }
}

async function loadSession(clinicId: string, id: string) {
  const s = await prisma.groupSession.findFirst({ where: { id, clinicId } });
  if (!s) throw new GroupSessionError("No encontramos esa sesión grupal.", 404);
  return s;
}

export const GroupSessionService = {
  async create(input: GroupSessionInput, actorId: string) {
    const title = input.title.trim();
    if (!title) throw new GroupSessionError("Ponle un nombre a la sesión.");
    if (!Number.isInteger(input.capacity) || input.capacity < 2 || input.capacity > MAX_CAPACITY) throw new GroupSessionError(`El cupo va de 2 a ${MAX_CAPACITY}.`);
    await assertSlotFree(input);
    const s = await prisma.groupSession.create({
      data: { clinicId: input.clinicId, title, doctorId: input.doctorId, boxId: input.boxId, treatmentId: input.treatmentId ?? null, startAt: input.startAt, endAt: input.endAt, capacity: input.capacity, notes: input.notes?.trim() || null, onlineBooking: input.onlineBooking === true, createdById: actorId },
    });
    await AuditService.record({ clinicId: input.clinicId, actorId, module: "agenda", action: "group_session_created", entityType: "group_session", entityId: s.id, summary: `Creó la sesión grupal «${title}» (${formatChile(input.startAt, "full")}, cupo ${input.capacity})` });
    await publish(input.clinicId, "appointments", s.id);
    return s;
  },

  /**
   * F-017 · Sesiones con cupos para la reserva online: solo las marcadas «se puede reservar en línea», activas, que
   * empiezan desde `leadMinutes` en adelante (como las horas sueltas) y dentro de `days`. Nunca incluye inscritos.
   */
  async publicList(clinicId: string, opts: { leadMinutes: number; days: number; now?: Date }) {
    const now = opts.now ?? new Date();
    const sessions = await prisma.groupSession.findMany({
      where: {
        clinicId,
        status: "ACTIVE",
        onlineBooking: true,
        startAt: { gte: new Date(now.getTime() + opts.leadMinutes * 60_000), lte: new Date(now.getTime() + opts.days * 86_400_000) },
      },
      orderBy: { startAt: "asc" },
      take: 60,
      select: {
        id: true,
        title: true,
        startAt: true,
        endAt: true,
        capacity: true,
        doctorId: true,
        doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
        appointments: { where: { status: { in: [...TAKES_SEAT] } }, select: { status: true } },
      },
    });
    return sessions
      .map((s) => ({
        id: s.id,
        title: s.title,
        doctorId: s.doctorId,
        doctorName: [s.doctor.profile?.firstName ?? "", s.doctor.profile?.lastName ?? ""].join(" ").trim() || "Profesional",
        startAt: s.startAt.toISOString(),
        endAt: s.endAt.toISOString(),
        seatsLeft: seatsLeft(s.capacity, s.appointments),
      }))
      .filter((s) => s.seatsLeft > 0);
  },

  /** Sesiones de la sede en un rango, con sus inscritos (para dibujar el bloque y su panel). */
  async list(clinicId: string, from: Date, to: Date) {
    const sessions = await prisma.groupSession.findMany({
      where: { clinicId, status: "ACTIVE", startAt: { lt: to }, endAt: { gt: from } },
      orderBy: { startAt: "asc" },
      include: {
        doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
        box: { select: { name: true } },
        appointments: {
          where: { status: { not: "CANCELLED" } },
          orderBy: { createdAt: "asc" },
          select: { id: true, status: true, paymentStatus: true, arrivedAt: true, patient: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    });
    return sessions.map((s) => ({
      id: s.id,
      title: s.title,
      doctorId: s.doctorId,
      doctorName: [s.doctor.profile?.firstName ?? "", s.doctor.profile?.lastName ?? ""].join(" ").trim() || "Profesional",
      boxId: s.boxId,
      boxName: s.box.name,
      startAt: s.startAt.toISOString(),
      endAt: s.endAt.toISOString(),
      capacity: s.capacity,
      notes: s.notes,
      onlineBooking: s.onlineBooking,
      seatsLeft: seatsLeft(s.capacity, s.appointments),
      participants: s.appointments.map((a) => ({
        appointmentId: a.id,
        patientId: a.patient.id,
        patientName: `${a.patient.firstName} ${a.patient.lastName}`.trim(),
        status: a.status,
        paymentStatus: a.paymentStatus,
        arrived: Boolean(a.arrivedAt),
      })),
    }));
  },

  /**
   * Inscribe a un paciente: crea su cita con las mismas reglas que una cita normal (choques del paciente, vacaciones,
   * feriados) y luego, con la fila de la sesión bloqueada, confirma que quedó dentro del cupo: si dos se inscriben a
   * la vez, se quedan los primeros y al último se le devuelve «La sesión está llena».
   */
  async addParticipant(clinicId: string, sessionId: string, patientId: string, actorId: string | null, opts: { online?: boolean } = {}) {
    const s = await loadSession(clinicId, sessionId);
    if (s.status !== "ACTIVE") throw new GroupSessionError("La sesión fue cancelada.", 409);
    if (s.endAt <= new Date()) throw new GroupSessionError("La sesión ya terminó.", 409);
    const already = await prisma.appointment.findFirst({ where: { groupSessionId: s.id, patientId, status: { not: "CANCELLED" } }, select: { id: true } });
    if (already) throw new GroupSessionError("Ese paciente ya está inscrito en la sesión.", 409);
    const current = await prisma.appointment.count({ where: { groupSessionId: s.id, status: { in: [...TAKES_SEAT] } } });
    if (current >= s.capacity) throw new GroupSessionError("La sesión está llena.", 409);

    let appt: { id: string };
    try {
      appt = await AppointmentsService.create({
        clinicId,
        patientId,
        doctorId: s.doctorId,
        boxId: s.boxId,
        startAt: s.startAt,
        endAt: s.endAt,
        notes: opts.online ? `Sesión grupal: ${s.title}. Reserva online, pendiente de confirmación por recepción.` : `Sesión grupal: ${s.title}`,
        createdBy: actorId,
        groupSessionId: s.id,
      });
    } catch (e) {
      throw new GroupSessionError(e instanceof Error ? e.message.replace(/^Conflicto de cita: /, "") : "No se pudo inscribir.", 409);
    }

    const over = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "GroupSession" WHERE id = ${s.id} FOR UPDATE`;
      const seats = await tx.appointment.findMany({
        where: { groupSessionId: s.id, status: { in: [...TAKES_SEAT] } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const fresh = await tx.groupSession.findUnique({ where: { id: s.id }, select: { capacity: true, status: true } });
      const position = seats.findIndex((x) => x.id === appt.id);
      if (fresh?.status !== "ACTIVE" || position < 0 || position >= (fresh?.capacity ?? 0)) {
        await tx.appointment.delete({ where: { id: appt.id } });
        return true;
      }
      return false;
    });
    if (over) throw new GroupSessionError("La sesión está llena.", 409);

    await AuditService.record({
      clinicId,
      actorId,
      ...(opts.online ? { actorName: "Reserva online" } : {}),
      module: "agenda",
      action: "group_session_joined",
      entityType: "appointment",
      entityId: appt.id,
      summary: opts.online ? `Un paciente tomó un cupo de la sesión grupal «${s.title}» desde la reserva online` : `Inscribió a un paciente en la sesión grupal «${s.title}»`,
    });
    await publish(clinicId, "appointments", appt.id);
    return { appointmentId: appt.id };
  },

  /** Saca a un participante: su cita queda cancelada y el cupo vuelve a estar libre. */
  async removeParticipant(clinicId: string, sessionId: string, appointmentId: string, actorId: string) {
    const appt = await prisma.appointment.findFirst({ where: { id: appointmentId, clinicId, groupSessionId: sessionId }, select: { id: true, status: true } });
    if (!appt) throw new GroupSessionError("Ese paciente no está en la sesión.", 404);
    if (appt.status === "CANCELLED") return;
    await AppointmentsService.cancel(appointmentId, clinicId, actorId, "Quitado de la sesión grupal");
    await publish(clinicId, "appointments", appointmentId);
  },

  /** Cambia nombre, cupo, hora, profesional o box. Mover la sesión mueve todas las citas de sus inscritos. */
  async update(
    clinicId: string,
    sessionId: string,
    input: { title?: string; capacity?: number; startAt?: Date; endAt?: Date; doctorId?: string; boxId?: string; notes?: string | null; onlineBooking?: boolean },
    actorId: string,
  ) {
    const s = await loadSession(clinicId, sessionId);
    if (s.status !== "ACTIVE") throw new GroupSessionError("La sesión fue cancelada.", 409);
    const taken = await prisma.appointment.findMany({ where: { groupSessionId: s.id, status: { in: [...TAKES_SEAT] } }, select: { id: true, patientId: true, status: true } });
    if (input.capacity !== undefined) {
      if (input.capacity < taken.length) throw new GroupSessionError(`Hay ${taken.length} inscritos: el cupo no puede ser menor. Quita participantes primero.`, 409);
      if (!Number.isInteger(input.capacity) || input.capacity < 2 || input.capacity > MAX_CAPACITY) throw new GroupSessionError(`El cupo va de 2 a ${MAX_CAPACITY}.`);
    }
    const next = {
      clinicId,
      doctorId: input.doctorId ?? s.doctorId,
      boxId: input.boxId ?? s.boxId,
      startAt: input.startAt ?? s.startAt,
      endAt: input.endAt ?? s.endAt,
    };
    const moved =
      next.startAt.getTime() !== s.startAt.getTime() || next.endAt.getTime() !== s.endAt.getTime() || next.doctorId !== s.doctorId || next.boxId !== s.boxId;
    const active = taken.filter((t) => (ACTIVE as readonly string[]).includes(t.status));
    if (moved) {
      await assertSlotFree(next, s.id);
      // Ningún inscrito puede quedar con dos citas a la vez.
      const clash = await prisma.appointment.findFirst({
        where: {
          clinicId,
          patientId: { in: active.map((t) => t.patientId) },
          status: { in: [...ACTIVE] },
          startAt: { lt: next.endAt },
          endAt: { gt: next.startAt },
          OR: [{ groupSessionId: null }, { groupSessionId: { not: s.id } }],
        },
        select: { patient: { select: { firstName: true, lastName: true } } },
      });
      if (clash) throw new GroupSessionError(`${clash.patient.firstName} ${clash.patient.lastName} ya tiene otra cita a esa hora.`, 409);
    }
    await prisma.$transaction([
      prisma.groupSession.update({
        where: { id: s.id },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() || s.title } : {}),
          ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
          ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
          ...(input.onlineBooking !== undefined ? { onlineBooking: input.onlineBooking } : {}),
          ...(moved ? next : {}),
        },
      }),
      ...(moved
        ? [
            prisma.appointment.updateMany({
              where: { id: { in: active.map((t) => t.id) } },
              // El recordatorio se vuelve a enviar para la hora nueva.
              data: { startAt: next.startAt, endAt: next.endAt, doctorId: next.doctorId, boxId: next.boxId, reminderSentAt: null },
            }),
          ]
        : []),
    ]);
    await AuditService.record({
      clinicId,
      actorId,
      module: "agenda",
      action: moved ? "group_session_moved" : "group_session_updated",
      entityType: "group_session",
      entityId: s.id,
      summary: moved ? `Movió la sesión grupal «${s.title}» al ${formatChile(next.startAt, "full")} (${active.length} citas)` : `Editó la sesión grupal «${s.title}»`,
    });
    await publish(clinicId, "appointments", s.id);
    return { moved, appointments: active.length };
  },

  /** Cancela la sesión y las citas de todos los inscritos, y les avisa por mensaje. */
  async cancel(clinicId: string, sessionId: string, actorId: string, reason?: string | null) {
    const s = await loadSession(clinicId, sessionId);
    if (s.status !== "ACTIVE") return { cancelled: 0, notified: 0 };
    const active = await prisma.appointment.findMany({ where: { groupSessionId: s.id, status: { in: [...ACTIVE] } }, select: { id: true, patientId: true, patient: { select: { firstName: true } } } });
    const now = new Date();
    await prisma.$transaction([
      prisma.groupSession.update({ where: { id: s.id }, data: { status: "CANCELLED" } }),
      prisma.appointment.updateMany({ where: { id: { in: active.map((a) => a.id) } }, data: { status: "CANCELLED", cancelledAt: now, cancelledVia: "reception" } }),
    ]);
    const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true, phone: true } });
    let notified = 0;
    for (const a of active) {
      try {
        const r = await MessagingService.send({
          clinicId,
          patientId: a.patientId,
          channel: "auto",
          template: "cita_cancelada",
          variables: [a.patient.firstName, clinic?.name ?? "la clínica", longDate(s.startAt), hm(s.startAt), clinic?.phone || "la sede"],
          purpose: "cancelacion",
          createdByUserId: actorId,
        });
        if (r.status === "SENT" || r.status === "QUEUED") notified++;
      } catch {
        // Queda registrado en OutboundMessage; recepción ve en la ficha si no llegó.
      }
    }
    await AuditService.record({
      clinicId,
      actorId,
      module: "agenda",
      action: "group_session_cancelled",
      entityType: "group_session",
      entityId: s.id,
      summary: `Canceló la sesión grupal «${s.title}» (${active.length} inscritos avisados)${reason?.trim() ? `: ${reason.trim()}` : ""}`,
    });
    await publish(clinicId, "appointments", s.id);
    return { cancelled: active.length, notified };
  },
};

import { prisma } from "@/lib/prisma";
import { AppointmentStatus, PaymentStatus, Prisma, type PaymentMethod } from "@prisma/client";
import { AuditService } from "@/server/audit/AuditService";
import { VacationsService } from "@/server/vacations/VacationsService";
import { WaitlistService } from "@/server/waitlist/WaitlistService";
import { EventsService } from "@/server/events/EventsService";
import { HolidayService } from "@/server/holidays/HolidayService";
import { ResourceService } from "@/server/resources/ResourceService";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { VideoCallService } from "@/server/video/VideoCallService";
import { professionalName } from "@/lib/people/professionalName";

const CONFLICT_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;
// Estados que cuentan para el tope diario de sobrecupos (las anuladas liberan el cupo).
const OVERBOOK_COUNT_STATUSES = ["SCHEDULED", "CONFIRMED", "COMPLETED"] as const;

/**
 * Choque de horario al agendar. `overbookable` indica que el choque es solo con el
 * profesional o el box (no con el paciente) y la clinica permite sobrecupos, asi la
 * agenda puede ofrecer "Agendar como sobrecupo" en vez de rechazar.
 */
export class AppointmentConflictError extends Error {
  constructor(
    message: string,
    readonly overbookable: boolean
  ) {
    super(message);
    this.name = "AppointmentConflictError";
  }
}

export type OverbookingConfig = { enabled: boolean; maxPerDay: number };

/** Dia calendario en hora de Chile, que es donde opera la agenda (YYYY-MM-DD). */
function agendaDayKey(date: Date) {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}

export async function getOverbookingConfig(clinicId: string): Promise<OverbookingConfig> {
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId },
    select: { overbookingEnabled: true, overbookingMaxPerDay: true },
  });
  return {
    enabled: settings?.overbookingEnabled ?? true,
    maxPerDay: settings?.overbookingMaxPerDay ?? 2,
  };
}

const APPOINTMENT_STATUSES = new Set<AppointmentStatus>(Object.values(AppointmentStatus));
const PAYMENT_STATUSES = new Set<PaymentStatus>(Object.values(PaymentStatus));

const appointmentInclude = {
  // Mínimo necesario para agendar (Ley 19.628): nombre, RUT y contacto; nada de dirección ni datos de salud.
  patient: { select: { id: true, firstName: true, lastName: true, secondLastName: true, run: true, phone: true, email: true } },
  // Solo los datos publicos del doctor: nunca permisos, rol ni credenciales.
  doctor: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } },
  box: true,
  // A qué viene (opcional): con esto Cobrar abre con el tratamiento y el precio puestos.
  treatment: { select: { id: true, name: true } },
  // PA11: salas y equipos que reserva la cita.
  resources: { select: { resource: { select: { id: true, name: true, kind: true } } } },
  treatmentPlan: {
    select: {
      id: true,
      name: true,
      status: true,
      startsAt: true,
      endsAt: true,
      _count: {
        select: {
          appointments: true,
        },
      },
      treatments: {
        select: {
          position: true,
          treatment: {
            select: {
              id: true,
              name: true,
              price: true,
            },
          },
        },
        orderBy: { position: "asc" },
      },
    },
  },
  paymentHistory: {
    include: {
      patientTreatment: {
        include: {
          treatment: {
            select: {
              id: true,
              name: true,
              price: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.AppointmentInclude;

type AppointmentWithRelations = Prisma.AppointmentGetPayload<{
  include: typeof appointmentInclude;
}>;

function toAppointmentStatus(value?: string | null): AppointmentStatus | undefined {
  return value && APPOINTMENT_STATUSES.has(value as AppointmentStatus)
    ? (value as AppointmentStatus)
    : undefined;
}

function toPaymentStatus(value?: string | null): PaymentStatus | undefined {
  return value && PAYMENT_STATUSES.has(value as PaymentStatus)
    ? (value as PaymentStatus)
    : undefined;
}

function toNumber(value: { toString(): string } | number) {
  return Number(typeof value === "number" ? value : value.toString());
}

function serializeAppointment(item: AppointmentWithRelations) {
  const { paymentHistory, treatmentPlan, resources, ...appointment } = item;

  return {
    ...appointment,
    resources: resources.map((r) => r.resource),
    treatmentPlan: treatmentPlan
      ? {
          id: treatmentPlan.id,
          name: treatmentPlan.name,
          status: treatmentPlan.status,
          startsAt: treatmentPlan.startsAt,
          endsAt: treatmentPlan.endsAt,
          sessionIndex: appointment.planSessionIndex ?? null,
          totalSessions: treatmentPlan._count.appointments,
          treatments: treatmentPlan.treatments.map((entry) => ({
            id: entry.treatment.id,
            name: entry.treatment.name,
            price: toNumber(entry.treatment.price),
            position: entry.position,
          })),
        }
      : null,
    paymentEntry: paymentHistory
      ? {
          id: paymentHistory.id,
          recordedAt: paymentHistory.recordedAt,
          status: paymentHistory.status,
          amount: toNumber(paymentHistory.amount),
          notes: paymentHistory.notes,
          treatment: {
            id: paymentHistory.patientTreatment.treatment.id,
            name: paymentHistory.patientTreatment.treatment.name,
            price: toNumber(paymentHistory.patientTreatment.treatment.price),
          },
        }
      : null,
  };
}

export type AppointmentInput = {
  clinicId: string;
  patientId: string;
  doctorId: string;
  boxId: string;
  /** A qué viene: un tratamiento de la clínica. */
  treatmentId?: string | null;
  treatmentPlanId?: string | null;
  planSessionIndex?: number | null;
  startAt: Date;
  endAt: Date;
  status?: string;
  paymentStatus?: string;
  notes?: string | null;
  attentionTypeKey?: string | null;
  /** Sobrecupo: se permite el cruce con otras citas del profesional/box. */
  isOverbook?: boolean;
  createdBy?: string | null;
  /** PA17: participante de una sesión grupal (comparte profesional, box y hora con los demás). */
  groupSessionId?: string | null;
  /** PA11: salas y equipos elegidos a mano (los que piden los tratamientos del plan se suman solos). */
  resourceIds?: string[];
  /** PA08: por videollamada. Sin `videoLink` se usa el enlace fijo del profesional; `false` la deja presencial. */
  video?: boolean;
  videoLink?: string | null;
};

export type AppointmentPaymentInput = {
  clinicId: string;
  treatmentId: string;
  status: string;
  amount: number;
  /** Medio de pago (opcional). Si no viene, se conserva el que tenía. */
  method?: PaymentMethod | null;
  notes?: string | null;
  performedAt?: Date | null;
  recordedAt?: Date | null;
};

export class AppointmentsService {
  static async list(params: {
    clinicId: string;
    from?: Date | null;
    to?: Date | null;
    doctorId?: string | null;
    patientId?: string | null;
    treatmentPlanId?: string | null;
    status?: string | null;
    q?: string | null;
  }) {
    const where: Prisma.AppointmentWhereInput = { clinicId: params.clinicId };

    if (params.from || params.to) {
      where.startAt = {};
      if (params.from) where.startAt.gte = params.from;
      if (params.to) where.startAt.lte = params.to;
    }

    if (params.doctorId) where.doctorId = params.doctorId;
    if (params.patientId) where.patientId = params.patientId;
    if (params.treatmentPlanId) where.treatmentPlanId = params.treatmentPlanId;
    const status = toAppointmentStatus(params.status);
    if (status) where.status = status;

    if (params.q) {
      where.OR = [
        { patient: { firstName: { contains: params.q, mode: "insensitive" } } },
        { patient: { lastName: { contains: params.q, mode: "insensitive" } } },
        { doctor: { profile: { firstName: { contains: params.q, mode: "insensitive" } } } },
        { doctor: { profile: { lastName: { contains: params.q, mode: "insensitive" } } } },
      ];
    }

    const items = await prisma.appointment.findMany({
      where,
      include: appointmentInclude,
      orderBy: { startAt: "asc" },
    });

    return items.map((item) => serializeAppointment(item));
  }

  static async getById(params: { id: string; clinicId: string; doctorId?: string | null }) {
    const item = await prisma.appointment.findFirst({
      where: {
        id: params.id,
        clinicId: params.clinicId,
        doctorId: params.doctorId ?? undefined,
      },
      include: appointmentInclude,
    });

    return item ? serializeAppointment(item) : null;
  }

  static async create(input: AppointmentInput) {
    const { write, after } = await this.prepare(input);
    const item = await write(prisma);
    await after(item);
    return serializeAppointment(item);
  }

  /**
   * Revisa todo lo que puede impedir la cita y devuelve cómo guardarla. Así, al firmar una consulta, el control se
   * agenda en la misma operación: o queda todo, o no queda nada.
   */
  static async prepare(input: AppointmentInput) {
    await this.ensureRelated(input.clinicId, input.patientId, input.doctorId, input.boxId);
    if (input.treatmentPlanId) {
      await this.ensureTreatmentPlan({
        clinicId: input.clinicId,
        patientId: input.patientId,
        treatmentPlanId: input.treatmentPlanId,
      });
    }
    await this.ensureTreatment(input.clinicId, input.treatmentId);
    const { isOverbook } = await this.assertNoConflicts(input);
    // Sesión 9 (B-11): no se agenda a un profesional en vacaciones aprobadas.
    await VacationsService.assertNotOnVacation(input.clinicId, input.doctorId, input.startAt);
    // PA01: feriados y cierres de la sede.
    await HolidayService.assertOpen(input.clinicId, input.startAt);
    await this.assertNoEventConflict(input);
    // PA11: box en mantención, y salas o equipos libres (los que pide el tratamiento o el plan se eligen solos).
    await this.assertBoxAvailable(input.boxId);
    const required = input.treatmentPlanId
      ? await this.planRequirements(input.treatmentPlanId)
      : input.treatmentId
        ? await ResourceService.requirementsFor(prisma, [input.treatmentId])
        : [];
    const resolved = await ResourceService.resolve(prisma, { clinicId: input.clinicId, startAt: input.startAt, endAt: input.endAt, required, explicit: input.resourceIds });
    if (!resolved.ok) throw new AppointmentConflictError(resolved.message, false);

    const videoLink = input.video ? await VideoCallService.linkFor(input) : null;

    const write = (db: Pick<typeof prisma, "appointment">) => db.appointment.create({
      data: {
        clinicId: input.clinicId,
        patientId: input.patientId,
        doctorId: input.doctorId,
        boxId: input.boxId,
        treatmentId: input.treatmentId || null,
        treatmentPlanId: input.treatmentPlanId ?? null,
        planSessionIndex:
          input.planSessionIndex !== null && input.planSessionIndex !== undefined
            ? Math.max(1, Math.trunc(input.planSessionIndex))
            : null,
        startAt: input.startAt,
        endAt: input.endAt,
        status: toAppointmentStatus(input.status) ?? "SCHEDULED",
        paymentStatus: toPaymentStatus(input.paymentStatus) ?? "PENDING",
        notes: input.notes ?? null,
        attentionTypeKey: input.attentionTypeKey ?? null,
        isOverbook,
        createdBy: input.createdBy ?? null,
        groupSessionId: input.groupSessionId ?? null,
        videoLink,
        ...(resolved.resourceIds.length ? { resources: { create: resolved.resourceIds.map((resourceId) => ({ resourceId })) } } : {}),
      },
      include: appointmentInclude,
    });
    /** Ya guardada: estado del plan y OP01, automatizaciones «al agendar» (nunca rompen el agendamiento). */
    const after = async (item: { id: string; clinicId: string; treatmentPlanId: string | null }) => {
      if (item.treatmentPlanId) await this.syncTreatmentPlanStatus(item.treatmentPlanId);
      await AppointmentAutomationService.onAppointmentChange(item.clinicId, item.id);
    };
    return { write, after };
  }

  static async update(id: string, clinicId: string, input: Partial<AppointmentInput>) {
    const current = await prisma.appointment.findFirst({
      where: { id, clinicId },
    });
    if (!current) {
      throw new Error("Cita no encontrada.");
    }

    // PA17: una cita de una sesión grupal se mueve con toda la sesión, desde su panel.
    if (
      current.groupSessionId &&
      ((input.startAt && input.startAt.getTime() !== current.startAt.getTime()) ||
        (input.endAt && input.endAt.getTime() !== current.endAt.getTime()) ||
        (input.doctorId && input.doctorId !== current.doctorId) ||
        (input.boxId && input.boxId !== current.boxId))
    ) {
      throw new Error("Esta cita es parte de una sesión grupal: cambia la hora, el profesional o el box desde el panel de la sesión.");
    }

    const next = {
      clinicId: current.clinicId,
      patientId: input.patientId ?? current.patientId,
      doctorId: input.doctorId ?? current.doctorId,
      boxId: input.boxId ?? current.boxId,
      startAt: input.startAt ?? current.startAt,
      endAt: input.endAt ?? current.endAt,
      // Una cita que ya era sobrecupo puede seguir cruzandose al moverla; si cae en un
      // hueco libre, assertNoConflicts la deja como cita normal.
      isOverbook: input.isOverbook ?? current.isOverbook,
    };

    await this.ensureRelated(next.clinicId, next.patientId, next.doctorId, next.boxId);
    const { isOverbook } = await this.assertNoConflicts({
      ...next,
      createdBy: input.createdBy ?? current.createdBy,
      status: input.status ?? current.status,
      paymentStatus: input.paymentStatus ?? current.paymentStatus,
      notes: input.notes ?? current.notes,
      excludeId: id,
      groupSessionId: current.groupSessionId,
      // Un sobrecupo existente que no cambia de profesional ni de dia no vuelve a pasar por el tope.
      enforceOverbookRules:
        !current.isOverbook ||
        next.doctorId !== current.doctorId ||
        agendaDayKey(next.startAt) !== agendaDayKey(current.startAt),
    } as AppointmentInput & { excludeId: string; enforceOverbookRules: boolean });
    if (input.startAt !== undefined || input.doctorId !== undefined) {
      await VacationsService.assertNotOnVacation(next.clinicId, next.doctorId, next.startAt);
    }
    // PA01: solo si cambia de día, así una cita que quedó en un feriado nuevo se puede confirmar o cobrar.
    if (input.startAt !== undefined && agendaDayKey(next.startAt) !== agendaDayKey(current.startAt)) {
      await HolidayService.assertOpen(next.clinicId, next.startAt);
    }
    // Igual que las vacaciones: solo al mover la cita, así una cita que ya existía antes del
    // evento se puede seguir confirmando o cobrando.
    if (input.startAt !== undefined || input.endAt !== undefined || input.doctorId !== undefined || input.boxId !== undefined) {
      await this.assertNoEventConflict(next);
    }
    // PA11: al cambiar de box, que no esté en mantención; al mover la cita o cambiar sus recursos, que sigan libres.
    if (input.boxId !== undefined && input.boxId !== current.boxId) await this.assertBoxAvailable(next.boxId);
    const timeChanged = next.startAt.getTime() !== current.startAt.getTime() || next.endAt.getTime() !== current.endAt.getTime();
    const newTreatment = input.treatmentId && input.treatmentId !== current.treatmentId ? input.treatmentId : null;
    if (newTreatment) await this.ensureTreatment(clinicId, newTreatment);
    let nextResources: string[] | null = null;
    if (input.resourceIds !== undefined || timeChanged || newTreatment) {
      const currentIds = (await prisma.appointmentResource.findMany({ where: { appointmentId: id }, select: { resourceId: true } })).map((r) => r.resourceId);
      const explicit = input.resourceIds ?? currentIds;
      const required = newTreatment ? await ResourceService.requirementsFor(prisma, [newTreatment]) : undefined;
      const resolved = await ResourceService.resolve(prisma, { clinicId, startAt: next.startAt, endAt: next.endAt, required, explicit, excludeAppointmentId: id });
      if (!resolved.ok) throw new AppointmentConflictError(resolved.message, false);
      if (input.resourceIds !== undefined || newTreatment) nextResources = resolved.resourceIds;
    }

    const videoLink = await VideoCallService.linkFor({ clinicId, doctorId: next.doctorId, video: input.video, videoLink: input.videoLink, current });

    const item = await prisma.appointment.update({
      where: { id },
      data: {
        videoLink,
        patientId: input.patientId ?? undefined,
        doctorId: input.doctorId ?? undefined,
        boxId: input.boxId ?? undefined,
        startAt: input.startAt ?? undefined,
        endAt: input.endAt ?? undefined,
        status: toAppointmentStatus(input.status),
        paymentStatus: toPaymentStatus(input.paymentStatus),
        notes: input.notes ?? undefined,
        treatmentId: input.treatmentId === undefined ? undefined : input.treatmentId || null,
        attentionTypeKey: input.attentionTypeKey === undefined ? undefined : input.attentionTypeKey || null,
        isOverbook,
        // Si la cita cambia de hora, el recordatorio ya enviado no vale: el cron vuelve a enviarlo.
        ...(input.startAt !== undefined && input.startAt.getTime() !== current.startAt.getTime()
          ? { reminderSentAt: null }
          : {}),
        // PA02: confirmación o cancelación marcada por el equipo.
        ...(toAppointmentStatus(input.status) === "CONFIRMED" && current.status !== "CONFIRMED" ? { confirmedAt: new Date(), confirmedVia: "reception" } : {}),
        ...(toAppointmentStatus(input.status) === "CANCELLED" && current.status !== "CANCELLED" ? { cancelledAt: new Date(), cancelledVia: "reception" } : {}),
        ...(toAppointmentStatus(input.status) === "SCHEDULED" && current.status === "CONFIRMED" ? { confirmedAt: null, confirmedVia: null } : {}),
        ...(nextResources !== null
          ? { resources: { deleteMany: { resourceId: { notIn: nextResources } }, connectOrCreate: nextResources.map((resourceId) => ({ where: { appointmentId_resourceId: { appointmentId: id, resourceId } }, create: { resourceId } })) } }
          : {}),
      },
      include: appointmentInclude,
    });

    if (item.treatmentPlanId) {
      await this.syncTreatmentPlanStatus(item.treatmentPlanId);
    }

    // PA16: si la cita se canceló o se movió, la hora anterior se ofrece a la lista de espera.
    const wasActive = current.status === "SCHEDULED" || current.status === "CONFIRMED";
    const moved = current.startAt.getTime() !== item.startAt.getTime() || current.doctorId !== item.doctorId;
    if (wasActive && (item.status === "CANCELLED" || moved)) {
      await WaitlistService.onSlotFreed({ clinicId, doctorId: current.doctorId, startAt: current.startAt, endAt: current.endAt });
    }
    // OP01: cancelada, no vino o atendida → automatizaciones de citas.
    if (item.status !== current.status) await AppointmentAutomationService.onAppointmentChange(clinicId, id);

    return serializeAppointment(item);
  }

  static async updatePayment(id: string, input: AppointmentPaymentInput) {
    const nextStatus = toPaymentStatus(input.status);
    if (!nextStatus) {
      throw new Error("Estado de pago inválido.");
    }

    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error("Monto inválido.");
    }

    const [appointment, treatment] = await Promise.all([
      prisma.appointment.findFirst({
        where: { id, clinicId: input.clinicId },
        include: appointmentInclude,
      }),
      prisma.treatment.findFirst({
        where: { id: input.treatmentId, clinicId: input.clinicId },
        select: { id: true },
      }),
    ]);

    if (!appointment) {
      throw new Error("Cita no encontrada.");
    }

    if (!treatment) {
      throw new Error("Tratamiento no encontrado.");
    }

    const recordedAt = input.recordedAt ?? new Date();
    const performedAt = input.performedAt ?? appointment.startAt;
    const currentPayment = appointment.paymentHistory;
    const shouldAutoCompleteAppointment =
      nextStatus === "PAID" &&
      appointment.startAt.getTime() <= recordedAt.getTime() &&
      (appointment.status === "SCHEDULED" || appointment.status === "CONFIRMED");

    const item = await prisma.$transaction(async (tx) => {
      if (currentPayment) {
        const nextRecordedAt =
          currentPayment.status !== "PAID" && nextStatus === "PAID"
            ? recordedAt
            : currentPayment.recordedAt;

        await tx.patientTreatment.update({
          where: { id: currentPayment.patientTreatmentId },
          data: {
            patientId: appointment.patientId,
            treatmentId: input.treatmentId,
            performedAt,
          },
        });

        return tx.appointment.update({
          where: { id },
          data: {
            paymentStatus: nextStatus,
            status: shouldAutoCompleteAppointment ? "COMPLETED" : undefined,
            paymentHistory: {
              update: {
                recordedAt: nextRecordedAt,
                status: nextStatus,
                amount: input.amount,
                ...(input.method !== undefined ? { method: input.method } : {}),
                notes: input.notes ?? null,
              },
            },
          },
          include: appointmentInclude,
        });
      }

      return tx.appointment.update({
        where: { id },
        data: {
          paymentStatus: nextStatus,
          status: shouldAutoCompleteAppointment ? "COMPLETED" : undefined,
          paymentHistory: {
            create: {
              recordedAt,
              status: nextStatus,
              amount: input.amount,
              method: input.method ?? null,
              notes: input.notes ?? null,
              patientTreatment: {
                create: {
                  patientId: appointment.patientId,
                  treatmentId: input.treatmentId,
                  performedAt,
                },
              },
            },
          },
        },
        include: appointmentInclude,
      });
    });

    if (item.treatmentPlanId) {
      await this.syncTreatmentPlanStatus(item.treatmentPlanId);
    }

    return serializeAppointment(item);
  }

  static async cancel(id: string, clinicId: string, author: string, detail?: string) {
    const current = await prisma.appointment.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Cita no encontrada.");
    }

    const item = await prisma.appointment.update({
      where: { id },
      data: { status: "CANCELLED" },
      include: appointmentInclude,
    });

    if (item.treatmentPlanId) {
      await this.syncTreatmentPlanStatus(item.treatmentPlanId);
    }
    // PA16: la hora liberada se ofrece a la lista de espera.
    if (current.status === "SCHEDULED" || current.status === "CONFIRMED") {
      await WaitlistService.onSlotFreed({ clinicId, doctorId: current.doctorId, startAt: current.startAt, endAt: current.endAt });
    }
    // OP01: automatizaciones «al cancelar».
    if (current.status !== "CANCELLED") await AppointmentAutomationService.onAppointmentChange(clinicId, id);

    await AuditService.log("appointment.cancel", author, detail);
    const byPatient = author.startsWith("paciente:");
    await AuditService.record({
      clinicId,
      actorId: byPatient ? null : author,
      actorName: byPatient ? "Paciente (portal)" : undefined,
      module: "agenda",
      action: "appointment_cancelled",
      entityType: "appointment",
      entityId: id,
      summary: `Canceló la cita de ${item.patient ? `${item.patient.firstName} ${item.patient.lastName}`.trim() : "un paciente"}`,
      detail: detail ?? null,
    });
    return serializeAppointment(item);
  }

  static async hardDelete(id: string, clinicId: string, author: string) {
    const current = await prisma.appointment.findFirst({
      where: { id, clinicId, status: "CANCELLED" },
      select: { id: true },
    });
    if (!current) {
      throw new Error("Solo se pueden eliminar citas canceladas.");
    }

    // Borrar la cita arrastraria su ficha clinica (cascada): si hay atencion registrada, no se permite.
    const clinicalData = await Promise.all([
      prisma.clinicalRecord.count({ where: { appointmentId: id } }),
      prisma.clinicalVisit.count({ where: { appointmentId: id } }),
    ]);
    if (clinicalData.some((count) => count > 0)) {
      throw new Error(
        "La cita tiene ficha clínica o atención registrada y no se puede eliminar. Déjala como cancelada."
      );
    }

    await prisma.appointment.delete({ where: { id } });
    await AuditService.log("appointment.delete", author, `Cita ${id} eliminada.`);
    await AuditService.record({ clinicId, actorId: author, module: "agenda", action: "appointment_deleted", entityType: "appointment", entityId: id, summary: "Eliminó una cita cancelada" });
  }

  /**
   * Valida choques de horario y devuelve si la cita queda efectivamente como sobrecupo:
   * solo lo es si se cruza con otra cita del profesional/box. Un sobrecupo que cae en un
   * hueco libre deja de serlo (no lleva badge ni cuenta para el tope).
   */
  private static async assertNoConflicts(
    input: AppointmentInput & { excludeId?: string; enforceOverbookRules?: boolean }
  ): Promise<{ isOverbook: boolean }> {
    const baseWhere: Prisma.AppointmentWhereInput = {
      clinicId: input.clinicId,
      id: input.excludeId ? { not: input.excludeId } : undefined,
      status: { in: [...CONFLICT_STATUSES] },
      startAt: { lt: input.endAt },
      endAt: { gt: input.startAt },
    };

    // El paciente nunca puede estar en dos citas a la vez, sea o no sobrecupo.
    const patientConflict = await prisma.appointment.findFirst({
      where: { ...baseWhere, patientId: input.patientId },
      select: { id: true },
    });
    if (patientConflict) {
      throw new AppointmentConflictError(
        "Conflicto de cita: el paciente ya tiene otra cita en ese horario.",
        false
      );
    }

    // PA17: una sesión grupal ocupa a su profesional y su box aunque todavía no tenga inscritos.
    const session = await prisma.groupSession.findFirst({
      where: {
        clinicId: input.clinicId,
        status: "ACTIVE",
        startAt: { lt: input.endAt },
        endAt: { gt: input.startAt },
        OR: [{ doctorId: input.doctorId }, { boxId: input.boxId }],
        ...(input.groupSessionId ? { id: { not: input.groupSessionId } } : {}),
      },
      select: { title: true, startAt: true, endAt: true },
    });
    if (session) {
      const hm = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
      throw new AppointmentConflictError(`Conflicto de agenda: sesión grupal «${session.title}» de ${hm.format(session.startAt)} a ${hm.format(session.endAt)}.`, false);
    }

    // Los demás participantes de la misma sesión grupal no son un choque.
    const resourceConflict = await prisma.appointment.findFirst({
      where: {
        ...baseWhere,
        OR: [{ doctorId: input.doctorId }, { boxId: input.boxId }],
        ...(input.groupSessionId ? { AND: [{ OR: [{ groupSessionId: null }, { groupSessionId: { not: input.groupSessionId } }] }] } : {}),
      },
      select: {
        startAt: true,
        endAt: true,
        doctorId: true,
        boxId: true,
        doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
        box: { select: { name: true } },
      },
    });
    if (!resourceConflict) return { isOverbook: false };

    const config = await getOverbookingConfig(input.clinicId);

    if (!input.isOverbook) {
      // QA sesión 10: decir con qué choca (profesional o box) y a qué hora.
      const hm = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
      const range = `de ${hm.format(resourceConflict.startAt)} a ${hm.format(resourceConflict.endAt)}`;
      const doctor = professionalName(resourceConflict.doctor, "El profesional");
      const detail =
        resourceConflict.doctorId === input.doctorId
          ? `${doctor} ya tiene una cita ${range}.`
          : `${resourceConflict.box.name} está ocupado ${range}.`;
      throw new AppointmentConflictError(`Conflicto de agenda: ${detail}`, config.enabled);
    }

    // Sobrecupo existente que no cambia de profesional ni de dia: se respeta aunque
    // luego se haya bajado el tope o desactivado la opcion.
    if (input.enforceOverbookRules === false) return { isOverbook: true };

    if (!config.enabled) {
      throw new Error("Los sobrecupos están desactivados en esta clínica.");
    }
    await this.assertOverbookLimit(input, config);
    return { isOverbook: true };
  }

  /** El motivo tiene que ser un tratamiento de esta clínica. */
  private static async ensureTreatment(clinicId: string, treatmentId: string | null | undefined) {
    if (!treatmentId) return;
    if (!(await prisma.treatment.count({ where: { id: treatmentId, clinicId } }))) throw new Error("Ese tratamiento ya no está en la clínica. Elige otro.");
  }

  /** PA11: un box en mantención no se agenda. */
  private static async assertBoxAvailable(boxId: string) {
    const name = await ResourceService.boxInMaintenance(prisma, boxId);
    if (name) throw new AppointmentConflictError(`Conflicto de agenda: ${name} está en mantención.`, false);
  }

  /** PA11: recursos que piden los tratamientos del plan de la cita. */
  private static async planRequirements(treatmentPlanId: string) {
    const rows = await prisma.treatmentPlanTreatment.findMany({ where: { planId: treatmentPlanId }, select: { treatmentId: true } });
    return ResourceService.requirementsFor(prisma, rows.map((r) => r.treatmentId));
  }

  /** Un evento de la clínica ocupa su sala y a quien lo dirige: ahí no se agenda (ni como sobrecupo). */
  private static async assertNoEventConflict(input: { clinicId: string; doctorId: string; boxId: string; startAt: Date; endAt: Date }) {
    const events = await EventsService.busyIntervals(prisma, input.clinicId, input.startAt, input.endAt);
    const clash = events.find((e) => e.boxId === input.boxId || e.hostId === input.doctorId);
    if (!clash) return;
    const hm = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
    const who = clash.boxId === input.boxId ? "El box" : "El profesional";
    throw new AppointmentConflictError(
      `Conflicto de agenda: ${who} está en el evento «${clash.title}» de ${hm.format(clash.startAt)} a ${hm.format(clash.endAt)}.`,
      false
    );
  }

  /** Tope diario de sobrecupos por profesional (0 = sin limite). */
  private static async assertOverbookLimit(
    input: AppointmentInput & { excludeId?: string },
    config: OverbookingConfig
  ) {
    if (config.maxPerDay <= 0) return;

    // Dia calendario en hora de Chile, que es donde opera la agenda.
    const dayKey = agendaDayKey(input.startAt);
    const windowStart = new Date(input.startAt.getTime() - 36 * 60 * 60 * 1000);
    const windowEnd = new Date(input.startAt.getTime() + 36 * 60 * 60 * 1000);

    const sameWindow = await prisma.appointment.findMany({
      where: {
        clinicId: input.clinicId,
        doctorId: input.doctorId,
        isOverbook: true,
        id: input.excludeId ? { not: input.excludeId } : undefined,
        status: { in: [...OVERBOOK_COUNT_STATUSES] },
        startAt: { gte: windowStart, lte: windowEnd },
      },
      select: { startAt: true },
    });
    const used = sameWindow.filter(
      (item) => agendaDayKey(item.startAt) === dayKey
    ).length;

    if (used >= config.maxPerDay) {
      throw new Error(
        `Este profesional ya tiene ${used} sobrecupo${used === 1 ? "" : "s"} ese día (máximo ${config.maxPerDay}).`
      );
    }
  }

  static async syncTreatmentPlanStatus(treatmentPlanId: string) {
    const sessions = await prisma.appointment.findMany({
      where: { treatmentPlanId },
      select: {
        status: true,
        endAt: true,
      },
      orderBy: { endAt: "asc" },
    });

    if (sessions.length === 0) return;

    const hasPendingSessions = sessions.some(
      (session) => session.status === "SCHEDULED" || session.status === "CONFIRMED"
    );

    const lastEndAt = sessions[sessions.length - 1]?.endAt ?? null;

    await prisma.treatmentPlan.update({
      where: { id: treatmentPlanId },
      data: {
        status: hasPendingSessions ? "ACTIVE" : "COMPLETED",
        endsAt: lastEndAt,
      },
    });
  }

  private static async ensureRelated(clinicId: string, patientId: string, doctorId: string, boxId: string) {
    const [patient, doctor, box] = await Promise.all([
      prisma.patient.findFirst({ where: { id: patientId, clinicId } }),
      prisma.user.findFirst({
        where: {
          id: doctorId,
          role: "DOCTOR",
          clinicMemberships: { some: { clinicId, status: "ACTIVE" } },
        },
      }),
      prisma.box.findFirst({ where: { id: boxId, clinicId, isActive: true } }),
    ]);

    if (!patient) throw new Error("Paciente no encontrado en la clínica.");
    if (!doctor) throw new Error("Doctor no encontrado en la clínica.");
    if (!box) throw new Error("Box no encontrado en la clínica.");
  }

  private static async ensureTreatmentPlan(input: {
    clinicId: string;
    patientId: string;
    treatmentPlanId: string;
  }) {
    const plan = await prisma.treatmentPlan.findFirst({
      where: {
        id: input.treatmentPlanId,
        clinicId: input.clinicId,
      },
      select: {
        patientId: true,
        status: true,
      },
    });

    if (!plan) {
      throw new Error("Plan de tratamiento no encontrado.");
    }

    if (plan.patientId !== input.patientId) {
      throw new Error("El plan de tratamiento no corresponde al paciente seleccionado.");
    }

    if (plan.status === "CANCELLED") {
      throw new Error("No se pueden agregar sesiones a un plan cancelado.");
    }
  }
}


import { VacationsService } from "@/server/vacations/VacationsService";
import { EventsService } from "@/server/events/EventsService";
import { HolidayService } from "@/server/holidays/HolidayService";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { ANY_PROFESSIONAL, mergeAnySlots, pickProfessional } from "@/lib/booking/anyProfessional";
import { areaOf, areasIn, type Area } from "@/lib/booking/areas";
import { normalizeId } from "@/lib/normalize";
import { isValidRun, formatRun } from "@/lib/run";
import {
  addDaysToDateString,
  chileDateString,
  chileLocalToDate,
  formatChileDateTime,
  formatChileTime,
} from "@/lib/chileTime";
import { toMinutes } from "@/lib/clinic/hours";
import { blocksOn, readOwnHours, type OwnHours } from "@/lib/clinic/ownHours";

const BLOCKING_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;
export const MIN_LEAD_MINUTES = 120;
export const MAX_DAYS_AHEAD = 30;
/** Tope de horas distintas por consulta (dos semanas cada 15 minutos caben enteras). Se corta siempre al terminar un día. */
const MAX_TIMES = 1000;
/**
 * Reservar y reagendar calculan las horas dentro de la transacción (bajo el candado por sede): son varias consultas
 * seguidas y con una base lejana pasan los 5 s por defecto de Prisma. Se da más margen (PA15).
 */
export const SLOT_TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;
const ALLOWED_SLOT_MINUTES = [15, 20, 30, 45, 60];

export type PublicClinic = {
  clinicId: string;
  name: string;
  address: string | null;
  phone: string | null;
  openingTime: string;
  closingTime: string;
  slotMinutes: number;
};

export type PublicDoctor = { id: string; name: string; specialty: string; /** Qué atiende, para elegir por eso. */ area: Area };

export type BookingSlot = {
  doctorId: string;
  date: string;
  time: string;
  startAt: string;
  endAt: string;
  /** Solo al agendar desde la consulta: un box que está libre a esa hora. */
  boxId?: string;
};

export type BookingPatientInput = {
  firstName: string;
  lastName: string;
  run: string;
  phone: string;
  email?: string;
  /** Sesión 9: acepta recordatorios y novedades. Solo se guarda al crear el paciente. */
  communicationsConsent?: boolean;
};

export class BookingError extends Error {}

type Db = Pick<typeof prisma, "appointment" | "box" | "user" | "patient" | "clinicEvent" | "clinicMembership">;

function minutesToTime(total: number) {
  return `${`${Math.floor(total / 60)}`.padStart(2, "0")}:${`${total % 60}`.padStart(2, "0")}`;
}

export function newBookingKey() {
  return randomBytes(9).toString("base64url");
}

export class BookingService {
  static async resolveClinic(bookingKey: string): Promise<PublicClinic> {
    const settings = await prisma.clinicSettings.findUnique({
      where: { bookingKey },
      select: {
        bookingEnabled: true,
        bookingSlotMinutes: true,
        clinic: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            openingTime: true,
            closingTime: true,
            isActive: true,
          },
        },
      },
    });

    if (!settings || !settings.bookingEnabled || !settings.clinic.isActive) {
      throw new BookingError("La reserva online no está disponible.");
    }

    return {
      clinicId: settings.clinic.id,
      name: settings.clinic.name,
      address: settings.clinic.address,
      phone: settings.clinic.phone,
      openingTime: settings.clinic.openingTime ?? "08:00",
      closingTime: settings.clinic.closingTime ?? "20:00",
      slotMinutes: ALLOWED_SLOT_MINUTES.includes(settings.bookingSlotMinutes)
        ? settings.bookingSlotMinutes
        : 30,
    };
  }

  /** PA15: datos de la sede para calcular horas al reagendar (no exige la reserva online encendida). */
  static async clinicById(clinicId: string, db: Pick<typeof prisma, "clinic"> = prisma): Promise<PublicClinic> {
    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { id: true, name: true, address: true, phone: true, openingTime: true, closingTime: true, isActive: true, settings: { select: { bookingSlotMinutes: true } } },
    });
    if (!clinic || !clinic.isActive) throw new BookingError("La sede no está disponible.");
    const minutes = clinic.settings?.bookingSlotMinutes ?? 30;
    return {
      clinicId: clinic.id,
      name: clinic.name,
      address: clinic.address,
      phone: clinic.phone,
      openingTime: clinic.openingTime ?? "08:00",
      closingTime: clinic.closingTime ?? "20:00",
      slotMinutes: ALLOWED_SLOT_MINUTES.includes(minutes) ? minutes : 30,
    };
  }

  static async listDoctors(clinicId: string, db: Db = prisma): Promise<PublicDoctor[]> {
    const doctors = await db.user.findMany({
      where: {
        role: "DOCTOR",
        status: "ACTIVE",
        clinicMemberships: { some: { clinicId, status: "ACTIVE" } },
        doctorProfile: { is: { isActive: true } },
      },
      select: {
        id: true,
        email: true,
        profile: { select: { firstName: true, lastName: true } },
        doctorProfile: { select: { specialty: true, profession: { select: { name: true, slug: true } } } },
      },
    });

    return doctors
      .map((doctor) => {
        const name = `${doctor.profile?.firstName ?? ""} ${doctor.profile?.lastName ?? ""}`.trim();
        return {
          id: doctor.id,
          // Nunca se expone el correo en la pagina publica.
          name: name || "Profesional",
          specialty:
            [doctor.doctorProfile?.profession?.name, doctor.doctorProfile?.specialty?.trim()]
              .filter((part, index, all) => part && all.indexOf(part) === index)
              .join(" · ") || "Atención general",
          area: areaOf(doctor.doctorProfile),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  }

  /** Quienes tienen días, horas o una duración de cita propios en la sede (los demás siguen a la clínica). */
  static async ownSchedules(clinicId: string, db: Db = prisma): Promise<Map<string, { hours: OwnHours | null; minutes: number | null }>> {
    const rows = await db.clinicMembership.findMany({ where: { clinicId, user: { role: "DOCTOR" } }, select: { userId: true, weeklyHours: true, visitMinutes: true } });
    return new Map(rows.map((r) => [r.userId, { hours: readOwnHours(r.weeklyHours), minutes: r.visitMinutes }]));
  }

  /** Todo se consulta por `db`: dentro de una transacción, usar otra conexión puede dejarla esperando a sí misma. */
  static async computeSlots(
    db: Db,
    clinic: PublicClinic,
    options: {
      doctorId?: string | null;
      /** Sin profesional elegido: solo quienes atienden esto (`areaOf`). */
      area?: string | null;
      fromDate?: string;
      days?: number;
      /** Cada cuántos minutos puede partir una cita (por defecto, lo que dura). */
      stepMinutes?: number;
      /** PA15: al reagendar, la cita que se mueve no ocupa su propia hora. */
      excludeAppointmentId?: string;
      /** PA15: largo de la cita que se mueve (por defecto, el bloque de la reserva). */
      durationMinutes?: number;
      /** Control que se acuerda en la consulta: puede ser hoy mismo o en varios meses, y tiene que servirle al paciente. */
      inside?: { horizonDays: number; patientId: string; boxId?: string };
    }
  ): Promise<BookingSlot[]> {
    const now = new Date();
    const today = chileDateString(now);
    const { inside } = options;
    const earliest = new Date(now.getTime() + (inside ? 0 : MIN_LEAD_MINUTES) * 60_000);

    const fromDate = options.fromDate && options.fromDate >= today ? options.fromDate : today;
    const maxDate = addDaysToDateString(today, inside?.horizonDays ?? MAX_DAYS_AHEAD);
    const days = Math.max(1, Math.min(options.days ?? 7, inside ? 400 : 14));

    // Configuración › Días y horario: solo los días que la sede atiende, cada uno con sus horas (sin feriados ni cierres).
    const calendar = await HolidayService.calendar(clinic.clinicId, fromDate, addDaysToDateString(fromDate, days - 1), db as never);
    const dates: string[] = [];
    for (let i = 0; i < days; i++) {
      const date = addDaysToDateString(fromDate, i);
      if (date > maxDate) break;
      if (calendar.hoursOn(date)) dates.push(date);
    }
    if (dates.length === 0) return [];

    const rangeStart = chileLocalToDate(dates[0], "00:00");
    const rangeEnd = chileLocalToDate(addDaysToDateString(dates[dates.length - 1], 1), "00:00");

    // Consultas independientes en paralelo (con una base lejana, en serie tardaban varios segundos).
    const [allDoctors, boxes, busy, events, vacations, sessions, schedules] = await Promise.all([
      inside && options.doctorId ? Promise.resolve([{ id: options.doctorId, area: null }]) : this.listDoctors(clinic.clinicId, db),
      db.box.findMany({ where: { clinicId: clinic.clinicId, isActive: true, NOT: { resource: { is: { status: "MAINTENANCE" } } } }, select: { id: true } }),
      db.appointment.findMany({
        where: {
          clinicId: clinic.clinicId,
          status: { in: [...BLOCKING_STATUSES] },
          startAt: { lt: rangeEnd },
          endAt: { gt: rangeStart },
          ...(options.excludeAppointmentId ? { id: { not: options.excludeAppointmentId } } : {}),
        },
        select: { doctorId: true, boxId: true, startAt: true, endAt: true, patientId: true },
      }),
      // Los eventos de la clínica ocupan su sala y a quien los dirige.
      EventsService.busyIntervals(db, clinic.clinicId, rangeStart, rangeEnd),
      // Sesión 9 (B-11): los días de vacaciones aprobadas del profesional no se ofrecen.
      VacationsService.approvedInRange(clinic.clinicId, dates[0], dates[dates.length - 1], db as unknown as typeof prisma),
      // PA17: las sesiones grupales ocupan a su profesional y su box (sus cupos no se ofrecen como horas sueltas).
      (db as unknown as typeof prisma).groupSession.findMany({
        where: { clinicId: clinic.clinicId, status: "ACTIVE", startAt: { lt: rangeEnd }, endAt: { gt: rangeStart } },
        select: { doctorId: true, boxId: true, startAt: true, endAt: true },
      }),
      this.ownSchedules(clinic.clinicId, db),
    ]);
    const doctors = allDoctors.filter((d) => (options.doctorId ? d.id === options.doctorId : !options.area || d.area?.key === options.area));
    if (doctors.length === 0 || boxes.length === 0) return [];
    busy.push(...events.map((e) => ({ doctorId: e.hostId ?? "", boxId: e.boxId ?? "", startAt: e.startAt, endAt: e.endAt, patientId: "" })));
    busy.push(...sessions.map((s) => ({ ...s, patientId: "" })));
    const onVacation = (doctorId: string, date: string) => vacations.some((v) => v.userId === doctorId && v.startDate <= date && v.endDate >= date);

    const fixed = options.durationMinutes && options.durationMinutes > 0 ? Math.min(options.durationMinutes, 8 * 60) : null;
    const slots: BookingSlot[] = [];
    const times = new Set<string>();

    for (const date of dates) {
      const dayStart = chileLocalToDate(date, "00:00");
      const dayEnd = chileLocalToDate(addDaysToDateString(date, 1), "00:00");
      const busyToday = busy.filter((item) => item.startAt < dayEnd && item.endAt > dayStart);
      const daySlots: BookingSlot[] = [];
      for (const doctor of doctors) {
        if (onVacation(doctor.id, date)) continue;
        const own = schedules.get(doctor.id);
        const length = fixed ?? own?.minutes ?? clinic.slotMinutes;
        const step = options.stepMinutes ?? own?.minutes ?? clinic.slotMinutes;
        for (const block of blocksOn(calendar.hoursOn(date), own?.hours ?? null, date)) {
          const close = toMinutes(block.close);
          for (let minute = toMinutes(block.open); minute + length <= close; minute += step) {
            const time = minutesToTime(minute);
            const startAt = chileLocalToDate(date, time);
            if (startAt < earliest) continue;
            const endAt = new Date(startAt.getTime() + length * 60_000);

            const overlapping = busyToday.filter((item) => item.startAt < endAt && item.endAt > startAt);
            if (overlapping.some((item) => item.doctorId === doctor.id)) continue;
            if (inside && overlapping.some((item) => item.patientId === inside.patientId)) continue;
            const busyBoxes = new Set(overlapping.map((item) => item.boxId));
            const freeBoxes = boxes.filter((box) => !busyBoxes.has(box.id));
            if (!freeBoxes.length) continue;

            daySlots.push({
              doctorId: doctor.id,
              date,
              time,
              startAt: startAt.toISOString(),
              endAt: endAt.toISOString(),
              // El mismo box de hoy si está libre; si no, cualquiera que lo esté.
              ...(inside ? { boxId: (freeBoxes.find((box) => box.id === inside.boxId) ?? freeBoxes[0]).id } : {}),
            });
          }
        }
      }
      // Por hora; a la misma hora, en el orden del equipo.
      daySlots.sort((a, b) => a.startAt.localeCompare(b.startAt));
      slots.push(...daySlots);
      for (const slot of daySlots) times.add(slot.startAt);
      if (!inside && times.size >= MAX_TIMES) break;
    }

    return slots;
  }

  static async getSlots(
    clinic: PublicClinic,
    options: { doctorId?: string | null; area?: string | null; fromDate?: string; days?: number }
  ) {
    // F-017: «cualquier profesional» ofrece cada hora una sola vez, siempre dentro de la misma atención.
    if (options.doctorId === ANY_PROFESSIONAL) {
      const area = this.areaFor(await this.listDoctors(clinic.clinicId), options.area);
      return mergeAnySlots(await this.computeSlots(prisma, clinic, { ...options, doctorId: null, area }));
    }
    return this.computeSlots(prisma, clinic, options);
  }

  /** Qué atiende un profesional, aunque ya no reciba reservas. */
  static async areaOfDoctor(doctorId: string, db: Pick<typeof prisma, "user"> = prisma): Promise<Area> {
    const row = await db.user.findUnique({ where: { id: doctorId }, select: { doctorProfile: { select: { specialty: true, profession: { select: { name: true, slug: true } } } } } });
    return areaOf(row?.doctorProfile);
  }

  /** La atención pedida. Si la clínica tiene una sola no hace falta decirla; si tiene varias, hay que elegir. */
  static areaFor(doctors: PublicDoctor[], wanted: string | null | undefined): string | null {
    const areas = areasIn(doctors);
    if (areas.length <= 1) return areas[0]?.key ?? null;
    if (wanted && areas.some((a) => a.key === wanted)) return wanted;
    throw new BookingError("Elige primero qué atención necesitas.");
  }

  /** El motivo elegido al reservar, si la clínica todavía lo ofrece. */
  static async treatmentFor(db: Pick<typeof prisma, "treatment">, clinicId: string, treatmentId: string | null | undefined): Promise<string | null> {
    if (!treatmentId) return null;
    return (await db.treatment.findFirst({ where: { id: treatmentId, clinicId, isActive: true }, select: { id: true } }))?.id ?? null;
  }

  /**
   * Crea la reserva. Todo ocurre bajo un candado por sede para que dos personas
   * no puedan tomar la misma hora (la comprobacion y la creacion son atomicas).
   */
  /**
   * Paciente por RUN en la sede; si no existe, se crea con los datos del formulario público.
   * Nunca reactiva ni modifica un paciente existente desde un formulario público.
   */
  static async findOrCreatePatient(db: Pick<typeof prisma, "patient">, clinicId: string, patient: BookingPatientInput) {
    const runNormalized = normalizeId(patient.run);
    const existing = await db.patient.findFirst({ where: { clinicId, runNormalized }, select: { id: true, isActive: true } });
    if (existing && !existing.isActive) {
      throw new BookingError("No pudimos completar la reserva con estos datos. Llama a la clínica.");
    }
    if (existing) return existing;
    return db.patient.create({
      data: {
        clinicId,
        firstName: patient.firstName.trim(),
        lastName: patient.lastName.trim(),
        run: formatRun(patient.run),
        runNormalized,
        phone: patient.phone.trim(),
        email: patient.email?.trim() || null,
        // Se le preguntó en el formulario: queda registrado lo que respondió (sí o no).
        communicationsConsent: patient.communicationsConsent === true,
        communicationsConsentAt: new Date(),
      },
      select: { id: true, isActive: true },
    });
  }

  static async book(input: {
    clinic: PublicClinic;
    doctorId: string;
    /** Con «cualquier profesional»: de qué atención. */
    area?: string | null;
    /** A qué viene. */
    treatmentId?: string | null;
    startAt: string;
    patient: BookingPatientInput;
    /** PA01/FI01: campaña (`c`) y `utm_*` del enlace. */
    origin?: { campaign?: string; utmSource?: string; utmMedium?: string; utmCampaign?: string };
  }) {
    const { clinic, patient } = input;

    if (!isValidRun(patient.run)) {
      throw new BookingError("El RUN no es válido. Revisa el número y el dígito verificador.");
    }

    const startAt = new Date(input.startAt);
    if (Number.isNaN(startAt.getTime())) {
      throw new BookingError("La hora elegida no es válida.");
    }

    const date = chileDateString(startAt);

    const result = await prisma.$transaction(async (tx) => {
      // El resultado se castea a texto porque Prisma no sabe leer columnas de tipo void.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${clinic.clinicId}`}))::text AS locked`;

      const any = input.doctorId === ANY_PROFESSIONAL;
      const doctors = any ? await this.listDoctors(clinic.clinicId, tx as unknown as Db) : [];
      const slots = await this.computeSlots(tx as unknown as Db, clinic, {
        doctorId: any ? null : input.doctorId,
        area: any ? this.areaFor(doctors, input.area) : null,
        fromDate: date,
        days: 1,
      });
      const free = slots.filter((item) => item.startAt === startAt.toISOString());
      if (!free.length) {
        throw new BookingError("Esa hora ya no está disponible. Elige otra.");
      }
      // F-017: con «cualquier profesional», la cita queda con quien tenga menos citas ese día entre los libres.
      let doctorId = input.doctorId;
      if (any) {
        const dayStart = chileLocalToDate(date, "00:00");
        const dayEnd = chileLocalToDate(addDaysToDateString(date, 1), "00:00");
        const counts = await tx.appointment.groupBy({
          by: ["doctorId"],
          where: { clinicId: clinic.clinicId, doctorId: { in: free.map((f) => f.doctorId) }, status: { in: [...BLOCKING_STATUSES] }, startAt: { gte: dayStart, lt: dayEnd } },
          _count: { _all: true },
        });
        const names = new Map(doctors.map((d) => [d.id, d.name]));
        doctorId = pickProfessional(free.map((f) => f.doctorId), new Map(counts.map((c) => [c.doctorId, c._count._all])), names) ?? free[0].doctorId;
      }
      const slot = free.find((item) => item.doctorId === doctorId) ?? free[0];

      const endAt = new Date(slot.endAt);

      const existing = await BookingService.findOrCreatePatient(tx, clinic.clinicId, patient);

      const patientBusy = await tx.appointment.findFirst({
        where: {
          clinicId: clinic.clinicId,
          patientId: existing.id,
          status: { in: [...BLOCKING_STATUSES] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { id: true },
      });
      if (patientBusy) {
        throw new BookingError("Ya tienes una reserva en ese horario.");
      }

      const overlapping = await tx.appointment.findMany({
        where: {
          clinicId: clinic.clinicId,
          status: { in: [...BLOCKING_STATUSES] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { boxId: true },
      });
      const busyBoxes = new Set(overlapping.map((item) => item.boxId));
      const eventsNow = await EventsService.busyIntervals(tx, clinic.clinicId, startAt, endAt);
      eventsNow.forEach((e) => e.boxId && busyBoxes.add(e.boxId));
      const boxes = await tx.box.findMany({
        // PA11: un box en mantención no se asigna.
        where: { clinicId: clinic.clinicId, isActive: true, NOT: { resource: { is: { status: "MAINTENANCE" } } } },
        select: { id: true },
        orderBy: { name: "asc" },
      });
      const freeBox = boxes.find((box) => !busyBoxes.has(box.id));
      if (!freeBox) {
        throw new BookingError("Esa hora ya no está disponible. Elige otra.");
      }

      const appointment = await tx.appointment.create({
        data: {
          clinicId: clinic.clinicId,
          patientId: existing.id,
          doctorId: slot.doctorId,
          boxId: freeBox.id,
          treatmentId: await this.treatmentFor(tx, clinic.clinicId, input.treatmentId),
          startAt,
          endAt,
          status: "SCHEDULED",
          notes: "Reserva online. Pendiente de confirmación por recepción.",
          bookingCampaign: input.origin?.campaign || null,
          utmSource: input.origin?.utmSource || null,
          utmMedium: input.origin?.utmMedium || null,
          utmCampaign: input.origin?.utmCampaign || null,
        },
        select: { id: true, startAt: true },
      });

      return { appointmentId: appointment.id, startAt: appointment.startAt, doctorId: slot.doctorId };
    }, SLOT_TRANSACTION);

    const doctors = await this.listDoctors(clinic.clinicId);
    const doctorName = doctors.find((d) => d.id === result.doctorId)?.name ?? "Profesional";

    return {
      appointmentId: result.appointmentId,
      doctorId: result.doctorId,
      startAt: result.startAt.toISOString(),
      when: formatChileDateTime(result.startAt),
      time: formatChileTime(result.startAt),
      doctorName,
      clinicName: clinic.name,
    };
  }
}

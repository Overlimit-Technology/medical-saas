import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, readableDay, weekdayOf } from "@/lib/chileTime";
import { holidaysBetween } from "@/lib/clinic/feriados";
import { DAY_NAMES, describeWeek, isDayHours, mainHours, savedWeek, weekOf, widestHours, type DayHours, type WeekHours } from "@/lib/clinic/hours";
import { AuditService } from "@/server/audit/AuditService";
import { professionalName } from "@/lib/people/professionalName";

/**
 * PA01 · Cuándo atiende una sede: su horario de cada día de la semana, menos los feriados de Chile (nacionales y de
 * su región) y sus cierres propios, más los días que abre por excepción. Lo usan la reserva por internet, la agenda y
 * la lista de espera (por medio de `BookingService.computeSlots`).
 */
export class HolidayError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "HolidayError";
  }
}

/** Regiones de Chile (ISO 3166-2) para los feriados regionales. */
export const CHILE_REGIONS: Array<{ code: string; name: string }> = [
  { code: "CL-AP", name: "Arica y Parinacota" },
  { code: "CL-TA", name: "Tarapacá" },
  { code: "CL-AN", name: "Antofagasta" },
  { code: "CL-AT", name: "Atacama" },
  { code: "CL-CO", name: "Coquimbo" },
  { code: "CL-VS", name: "Valparaíso" },
  { code: "CL-RM", name: "Metropolitana de Santiago" },
  { code: "CL-LI", name: "Libertador General Bernardo O'Higgins" },
  { code: "CL-ML", name: "Maule" },
  { code: "CL-NB", name: "Ñuble" },
  { code: "CL-BI", name: "Biobío" },
  { code: "CL-AR", name: "La Araucanía" },
  { code: "CL-LR", name: "Los Ríos" },
  { code: "CL-LL", name: "Los Lagos" },
  { code: "CL-AI", name: "Aysén del General Carlos Ibáñez del Campo" },
  { code: "CL-MA", name: "Magallanes y de la Antártica Chilena" },
];
const REGION_CODES = new Set(CHILE_REGIONS.map((r) => r.code));
const MAX_RANGE_DAYS = 62;

export type ClosedDay = { date: string; name: string; kind: "holiday" | "closure" | "weekday" };
export type ClinicCalendar = {
  /** Días cerrados del rango, con su motivo. */
  closed: Map<string, ClosedDay>;
  /** Horario de ese día, o null si no se atiende. */
  hoursOn: (date: string) => DayHours | null;
};
type Db = Pick<typeof prisma, "holiday" | "clinicClosure" | "clinic">;
const CLINIC_HOURS = { regionCode: true, openingTime: true, closingTime: true, weeklyHours: true, closedOnHolidays: true } as const;

/** Regla pura: combina feriados, excepciones y cierres de la sede en un mapa día → motivo. */
export function mergeClosedDays(
  holidays: Array<{ date: string; name: string; regionCode: string }>,
  closures: Array<{ date: string; kind: string; name: string | null }>,
  regionCode: string | null,
  /** Semana guardada por la sede: sus días sin horario también quedan cerrados. */
  weekly?: { week: WeekHours; from: string; to: string } | null,
): Map<string, ClosedDay> {
  const out = new Map<string, ClosedDay>();
  if (weekly) {
    for (let d = weekly.from; d <= weekly.to; d = addDaysToDateString(d, 1)) {
      const w = weekdayOf(d);
      if (!weekly.week[w]) out.set(d, { date: d, name: `Los ${DAY_NAMES[w]}${w === 0 || w === 6 ? "s" : ""} no se atiende`, kind: "weekday" });
    }
  }
  for (const h of holidays) {
    if (h.regionCode && h.regionCode !== regionCode) continue;
    const prev = out.get(h.date);
    out.set(h.date, { date: h.date, name: prev?.kind === "holiday" ? `${prev.name} · ${h.name}` : h.name, kind: "holiday" });
  }
  for (const c of closures) {
    if (c.kind === "OPEN") out.delete(c.date);
    else out.set(c.date, { date: c.date, name: c.name?.trim() || "Sede cerrada", kind: "closure" });
  }
  return out;
}

export const HolidayService = {
  /** Qué días atiende la sede entre dos fechas (inclusive) y a qué horas. */
  async calendar(clinicId: string, from: string, to: string, db: Db = prisma): Promise<ClinicCalendar> {
    const [clinic, stored, closures] = await Promise.all([
      db.clinic.findUnique({ where: { id: clinicId }, select: CLINIC_HOURS }),
      db.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true, name: true, regionCode: true } }),
      db.clinicClosure.findMany({ where: { clinicId, date: { gte: from, lte: to } }, select: { date: true, kind: true, name: true } }),
    ]);
    const week = weekOf(clinic);
    const saved = savedWeek(clinic);
    const holidays = clinic?.closedOnHolidays === false ? [] : holidaysBetween(from, to, stored);
    const closed = mergeClosedDays(holidays, closures, clinic?.regionCode ?? null, saved ? { week: saved, from, to } : null);
    const opened = new Set(closures.filter((c) => c.kind === "OPEN").map((c) => c.date));
    return {
      closed,
      // Un día abierto por excepción (un domingo, por ejemplo) usa el horario habitual de la sede.
      hoursOn: (date) => (closed.has(date) ? null : week[weekdayOf(date)] ?? (opened.has(date) ? mainHours(week) : null)),
    };
  },

  /** Días cerrados de la sede entre dos fechas (inclusive), con su nombre. */
  async closedDays(clinicId: string, from: string, to: string, db: Db = prisma): Promise<Map<string, ClosedDay>> {
    return (await this.calendar(clinicId, from, to, db)).closed;
  },

  /** Agenda: no se agenda ni se mueve una cita a un día cerrado de la sede (409 «Conflicto: …»). */
  async assertOpen(clinicId: string, startAt: Date) {
    const day = chileDateString(startAt);
    const closed = (await this.closedDays(clinicId, day, day)).get(day);
    if (closed) {
      throw new Error(
        `Conflicto: la sede no atiende ese día (${closed.name}). Si ese día atienden, ábrelo en Configuración › Días y horario.`,
      );
    }
  },

  /** Configuración › Días y horario: la semana, los feriados del año (con la marca de la sede) y los días que cambió. */
  async yearView(clinicId: string, year: number) {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const [clinic, stored, closures] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: clinicId }, select: CLINIC_HOURS }),
      prisma.holiday.findMany({ where: { year }, select: { date: true, name: true, regionCode: true } }),
      prisma.clinicClosure.findMany({ where: { clinicId, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    ]);
    const regionCode = clinic?.regionCode && REGION_CODES.has(clinic.regionCode) ? clinic.regionCode : null;
    const opened = closures.filter((c) => c.kind === "OPEN").map((c) => c.date);
    return {
      week: weekOf(clinic),
      weekSaved: savedWeek(clinic) !== null,
      closedOnHolidays: clinic?.closedOnHolidays !== false,
      regionCode,
      regions: CHILE_REGIONS,
      holidays: holidaysBetween(from, to, stored)
        .filter((h) => !h.regionCode || h.regionCode === regionCode)
        .map((h) => ({ date: h.date, name: h.name, regional: Boolean(h.regionCode), worked: opened.includes(h.date) })),
      opened,
      closures: closures.filter((c) => c.kind === "CLOSED").map((c) => ({ id: c.id, date: c.date, name: c.name })),
    };
  },

  /** Guarda qué días se atiende y a qué horas. Devuelve las citas que quedaron en un día que ya no se atiende. */
  async setWeek(clinicId: string, input: unknown, actorId: string) {
    const raw = Array.isArray(input) && input.length === 7 ? input : null;
    if (!raw || raw.some((d) => d !== null && !isDayHours(d))) throw new HolidayError("Revisa las horas: la de cierre tiene que ser después de la de apertura.");
    const week = savedWeek({ weeklyHours: raw });
    if (!week) throw new HolidayError("Deja al menos un día de atención.");
    const { open, close } = widestHours(week);
    await prisma.clinic.update({ where: { id: clinicId }, data: { weeklyHours: week as never, openingTime: open, closingTime: close } });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_hours", entityType: "clinic", entityId: clinicId, summary: `Horario de atención: ${describeWeek(week)}` });
  },

  /** La sede cierra (o atiende) todos los feriados de Chile. */
  async setHolidaysClosed(clinicId: string, closed: boolean, actorId: string) {
    await prisma.clinic.update({ where: { id: clinicId }, data: { closedOnHolidays: closed } });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_holidays", entityType: "clinic", entityId: clinicId, summary: closed ? "La sede cierra los feriados" : "La sede atiende los feriados" });
  },

  /** Cierra varios días seguidos (vacaciones de la clínica). Devuelve las citas que habría que mover. */
  async closeRange(clinicId: string, input: { from: string; to: string; name?: string | null }, actorId: string) {
    if (input.to < input.from) throw new HolidayError("El último día tiene que ser después del primero.");
    const days: string[] = [];
    for (let d = input.from; d <= input.to; d = addDaysToDateString(d, 1)) {
      days.push(d);
      if (days.length > MAX_RANGE_DAYS) throw new HolidayError(`Puedes cerrar hasta ${MAX_RANGE_DAYS} días de una vez.`);
    }
    const name = input.name?.trim() || null;
    await prisma.$transaction([
      prisma.clinicClosure.deleteMany({ where: { clinicId, date: { in: days } } }),
      prisma.clinicClosure.createMany({ data: days.map((date) => ({ clinicId, date, kind: "CLOSED", name, createdById: actorId })) }),
    ]);
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_closure", entityType: "clinic", entityId: clinicId, summary: `Cierre de la sede del ${readableDay(input.from)} al ${readableDay(input.to)}${name ? ` (${name})` : ""}` });
    return this.appointmentsOn(clinicId, input.from, input.to);
  },

  /** Vuelve atrás todos los cambios hechos a mano entre dos fechas (cierres y días abiertos). */
  async clearRange(clinicId: string, from: string, to: string, actorId: string) {
    const r = await prisma.clinicClosure.deleteMany({ where: { clinicId, date: { gte: from, lte: to } } });
    if (!r.count) throw new HolidayError("No hay cambios en esos días.", 404);
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_closure_removed", entityType: "clinic", entityId: clinicId, summary: `Quitó los cambios del ${readableDay(from)} al ${readableDay(to)}` });
  },

  async setRegion(clinicId: string, regionCode: string | null, actorId: string) {
    if (regionCode && !REGION_CODES.has(regionCode)) throw new HolidayError("Región no válida.");
    await prisma.clinic.update({ where: { id: clinicId }, data: { regionCode } });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_region", entityType: "clinic", entityId: clinicId, summary: `Región de la sede para feriados: ${regionCode ?? "sin región"}` });
  },

  /** Cierre propio (CLOSED) o feriado trabajado (OPEN). Devuelve las citas de ese día que habría que mover. */
  async setDay(clinicId: string, input: { date: string; kind: "CLOSED" | "OPEN"; name?: string | null }, actorId: string) {
    await prisma.clinicClosure.upsert({
      where: { clinicId_date: { clinicId, date: input.date } },
      create: { clinicId, date: input.date, kind: input.kind, name: input.name?.trim() || null, createdById: actorId },
      update: { kind: input.kind, name: input.name?.trim() || null, createdById: actorId },
    });
    await AuditService.record({
      clinicId,
      actorId,
      module: "configuracion",
      action: input.kind === "OPEN" ? "holiday_worked" : "clinic_closure",
      entityType: "clinic",
      entityId: clinicId,
      summary: input.kind === "OPEN" ? `La sede trabaja el feriado del ${readableDay(input.date)}` : `Cierre de la sede el ${readableDay(input.date)}${input.name ? ` (${input.name.trim()})` : ""}`,
    });
    return input.kind === "CLOSED" ? this.appointmentsOn(clinicId, input.date, input.date) : [];
  },

  /** Quita un cierre propio o vuelve a respetar un feriado. Devuelve las citas a mover si el día vuelve a ser feriado. */
  async clearDay(clinicId: string, date: string, actorId: string) {
    const r = await prisma.clinicClosure.deleteMany({ where: { clinicId, date } });
    if (!r.count) throw new HolidayError("No hay cambios para ese día.", 404);
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_closure_removed", entityType: "clinic", entityId: clinicId, summary: `Quitó el cambio del ${readableDay(date)}` });
    const closed = await this.closedDays(clinicId, date, date);
    return closed.has(date) ? this.appointmentsOn(clinicId, date, date) : [];
  },

  /** Citas vigentes de la sede en días cerrados dentro del rango (para moverlas, como con las vacaciones). */
  async appointmentsOn(clinicId: string, from: string, to: string) {
    const items = await prisma.appointment.findMany({
      where: {
        clinicId,
        status: { in: ["SCHEDULED", "CONFIRMED"] },
        startAt: { gte: chileLocalToDate(from, "00:00"), lt: chileLocalToDate(addDaysToDateString(to, 1), "00:00") },
      },
      select: { id: true, startAt: true, patient: { select: { firstName: true, lastName: true } }, doctor: { select: { profile: { select: { firstName: true, lastName: true } } } } },
      orderBy: { startAt: "asc" },
      take: 200,
    });
    return items.map((a) => ({
      id: a.id,
      startAt: a.startAt.toISOString(),
      patientName: `${a.patient.firstName} ${a.patient.lastName}`.trim(),
      doctorName: professionalName(a.doctor),
    }));
  },

  /** Citas vigentes en días cerrados de los próximos 180 días (aviso en Configuración y en la agenda). */
  async upcomingConflicts(clinicId: string, today: string) {
    const to = addDaysToDateString(today, 180);
    const closed = await this.closedDays(clinicId, today, to);
    if (!closed.size) return [];
    const days = Array.from(closed.keys()).sort();
    const appts = await this.appointmentsOn(clinicId, days[0], days[days.length - 1]);
    return appts.filter((a) => closed.has(chileDateString(new Date(a.startAt)))).map((a) => ({ ...a, closedName: closed.get(chileDateString(new Date(a.startAt)))!.name }));
  },
};

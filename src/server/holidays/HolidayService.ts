import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { professionalName } from "@/lib/people/professionalName";

/**
 * PA01 · Días cerrados de una sede: feriados de Chile (nacionales y de su región), menos los que la sede marca como
 * día de trabajo, más sus cierres propios. Lo usan la reserva online, la agenda y la lista de espera (por medio de
 * `BookingService.computeSlots`).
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

export type ClosedDay = { date: string; name: string; kind: "holiday" | "closure" };
type Db = Pick<typeof prisma, "holiday" | "clinicClosure" | "clinic">;

/** Regla pura: combina feriados, excepciones y cierres de la sede en un mapa día → motivo. */
export function mergeClosedDays(
  holidays: Array<{ date: string; name: string; regionCode: string }>,
  closures: Array<{ date: string; kind: string; name: string | null }>,
  regionCode: string | null,
): Map<string, ClosedDay> {
  const out = new Map<string, ClosedDay>();
  for (const h of holidays) {
    if (h.regionCode && h.regionCode !== regionCode) continue;
    const prev = out.get(h.date);
    out.set(h.date, { date: h.date, name: prev ? `${prev.name} · ${h.name}` : h.name, kind: "holiday" });
  }
  for (const c of closures) {
    if (c.kind === "OPEN") out.delete(c.date);
    else out.set(c.date, { date: c.date, name: c.name?.trim() || "Sede cerrada", kind: "closure" });
  }
  return out;
}

export const HolidayService = {
  /** Días cerrados de la sede entre dos fechas (inclusive), con su nombre. */
  async closedDays(clinicId: string, from: string, to: string, db: Db = prisma): Promise<Map<string, ClosedDay>> {
    const [clinic, holidays, closures] = await Promise.all([
      db.clinic.findUnique({ where: { id: clinicId }, select: { regionCode: true } }),
      db.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true, name: true, regionCode: true }, orderBy: [{ date: "asc" }, { regionCode: "asc" }] }),
      db.clinicClosure.findMany({ where: { clinicId, date: { gte: from, lte: to } }, select: { date: true, kind: true, name: true } }),
    ]);
    return mergeClosedDays(holidays, closures, clinic?.regionCode ?? null);
  },

  /** Agenda: no se agenda ni se mueve una cita a un día cerrado de la sede (409 «Conflicto: …»). */
  async assertOpen(clinicId: string, startAt: Date) {
    const day = chileDateString(startAt);
    const closed = (await this.closedDays(clinicId, day, day)).get(day);
    if (closed) {
      throw new Error(
        `Conflicto: la sede no atiende ese día (${closed.name}). Si se trabaja, márcalo en Configuración › Feriados y cierres.`,
      );
    }
  },

  /** Configuración › Horarios › Feriados: feriados del año (con la marca de la sede) y cierres propios. */
  async yearView(clinicId: string, year: number) {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const [clinic, holidays, closures] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: clinicId }, select: { regionCode: true } }),
      prisma.holiday.findMany({ where: { year }, orderBy: [{ date: "asc" }, { regionCode: "asc" }] }),
      prisma.clinicClosure.findMany({ where: { clinicId, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    ]);
    const regionCode = clinic?.regionCode ?? null;
    const opened = new Set(closures.filter((c) => c.kind === "OPEN").map((c) => c.date));
    return {
      regionCode,
      regions: CHILE_REGIONS,
      sources: Array.from(new Set(holidays.map((h) => h.source))),
      holidays: holidays
        .filter((h) => !h.regionCode || h.regionCode === regionCode)
        .map((h) => ({ date: h.date, name: h.name, regional: Boolean(h.regionCode), worked: opened.has(h.date) })),
      closures: closures.filter((c) => c.kind === "CLOSED").map((c) => ({ id: c.id, date: c.date, name: c.name })),
    };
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
      summary: input.kind === "OPEN" ? `La sede trabaja el feriado del ${input.date}` : `Cierre de la sede el ${input.date}${input.name ? ` (${input.name.trim()})` : ""}`,
    });
    return input.kind === "CLOSED" ? this.appointmentsOn(clinicId, input.date, input.date) : [];
  },

  /** Quita un cierre propio o vuelve a respetar un feriado. Devuelve las citas a mover si el día vuelve a ser feriado. */
  async clearDay(clinicId: string, date: string, actorId: string) {
    const r = await prisma.clinicClosure.deleteMany({ where: { clinicId, date } });
    if (!r.count) throw new HolidayError("No hay cambios para ese día.", 404);
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "clinic_closure_removed", entityType: "clinic", entityId: clinicId, summary: `Quitó el cambio del ${date}` });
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

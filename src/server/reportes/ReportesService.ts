import { prisma } from "@/lib/prisma";
import { addDaysToDateString, weekdayOf } from "@/lib/chileTime";
import { dayRange, todayString } from "@/server/shell/ShellService";
import { ResourceService } from "@/server/resources/ResourceService";
import { sumRows } from "@/lib/cash/moneyRows";
import { loadMoneyRows } from "@/server/cash/moneyRowsService";
import { loadExpenses } from "@/server/reportes/panelFacts";
import { avgTicket, recurrenceRate, retentionRate } from "@/lib/reportes/loyalty";
import { campaignStats, type OriginRow } from "@/lib/reportes/campaigns";

/**
 * Reportes del Administrador (sesión 6): cada indicador del período comparado con el período
 * anterior del mismo largo (p. ej. últimos 30 días contra los 30 anteriores). Sin datos clínicos.
 */
export type Periodo = "semana" | "mes" | "trimestre";
const DAYS: Record<Periodo, number> = { semana: 7, mes: 30, trimestre: 90 };

const minutesOf = (hhmm: string | null | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};
const personName = (p: { firstName: string; lastName: string } | null | undefined, fallback = "") =>
  p ? `${p.firstName} ${p.lastName}`.trim() : fallback;

type Range = { from: string; to: string; start: Date; end: Date };

function rangeOf(fromStr: string, toStrInclusive: string): Range {
  return { from: fromStr, to: toStrInclusive, start: dayRange(fromStr).start, end: dayRange(toStrInclusive).end };
}

/** Días de atención del rango: se excluyen los domingos (supuesto simple, anotado en decisiones.md). */
function workingDays(r: Range) {
  let n = 0;
  for (let d = r.from; d <= r.to; d = addDaysToDateString(d, 1)) if (weekdayOf(d) !== 0) n += 1;
  return n;
}

async function attendedPatients(clinicId: string, r: Range) {
  const rows = await prisma.appointment.findMany({
    where: { clinicId, status: "COMPLETED", startAt: { gte: r.start, lt: r.end } },
    select: { patientId: true },
    distinct: ["patientId"],
  });
  return rows.map((x) => x.patientId);
}

async function metrics(clinicId: string, r: Range, boxes: number, dayMinutes: number) {
  const [money, spent, byStatus, booked, perDoctor] = await Promise.all([
    // Fase 5: lo cobrado sale del mismo cálculo que Inicio (caja por turno); antes solo se leía la caja antigua.
    loadMoneyRows(clinicId, r.start, r.end),
    loadExpenses(clinicId, r.from, r.to),
    prisma.appointment.groupBy({ by: ["status"], _count: { _all: true }, where: { clinicId, startAt: { gte: r.start, lt: r.end } } }),
    prisma.appointment.findMany({
      where: { clinicId, startAt: { gte: r.start, lt: r.end }, status: { in: ["SCHEDULED", "CONFIRMED", "COMPLETED"] } },
      select: { startAt: true, endAt: true },
    }),
    prisma.appointment.groupBy({
      by: ["doctorId", "status"],
      _count: { _all: true },
      where: { clinicId, startAt: { gte: r.start, lt: r.end }, status: { in: ["COMPLETED", "NO_SHOW", "CANCELLED"] } },
    }),
  ]);
  // F-044: pacientes atendidos en el rango y cuántos ya se habían atendido antes.
  const attendedIds = await attendedPatients(clinicId, r);
  const returning = attendedIds.length
    ? (
        await prisma.appointment.findMany({
          where: { clinicId, status: "COMPLETED", startAt: { lt: r.start }, patientId: { in: attendedIds } },
          select: { patientId: true },
          distinct: ["patientId"],
        })
      ).length
    : 0;
  const count = (s: string) => byStatus.find((x) => x.status === s)?._count._all ?? 0;
  const income = Math.round(sumRows(money.collected) + sumRows(money.manualIn));
  const expense = spent.reduce((total, e) => total + e.amount, 0);
  const completed = count("COMPLETED");
  const noShow = count("NO_SHOW");
  const bookedMin = booked.reduce((s, a) => s + Math.max(0, (a.endAt.getTime() - a.startAt.getTime()) / 60000), 0);
  const capacity = boxes * dayMinutes * workingDays(r);
  return {
    income,
    expense,
    net: income - expense,
    completed,
    noShow,
    cancelled: count("CANCELLED"),
    noShowRate: completed + noShow > 0 ? Math.round((noShow / (completed + noShow)) * 100) : null,
    occupancy: capacity > 0 ? Math.min(100, Math.round((bookedMin / capacity) * 100)) : null,
    // Igual que en Reportes: quienes se atendieron por primera vez en el período (no las fichas creadas).
    newPatients: attendedIds.length - returning,
    avgTicket: avgTicket(income, completed),
    recurrence: recurrenceRate(attendedIds.length, returning),
    retention: null as number | null,
    perDoctor,
    attendedIds,
  };
}

const ORIGIN_SELECT = { patientId: true, status: true, bookingCampaign: true, utmSource: true, utmMedium: true, utmCampaign: true } as const;
const HAS_ORIGIN = [{ bookingCampaign: { not: null } }, { utmSource: { not: null } }, { utmCampaign: { not: null } }];

/** F-043: reservas online con campaña o UTM, hechas en el período (por fecha de reserva), contra el período anterior. */
async function byCampaign(clinicId: string, current: Range, previous: Range) {
  const [cur, prev] = await Promise.all([
    prisma.appointment.findMany({ where: { clinicId, createdAt: { gte: current.start, lt: current.end }, OR: HAS_ORIGIN }, select: ORIGIN_SELECT, orderBy: { createdAt: "asc" }, take: 5000 }),
    prisma.appointment.findMany({ where: { clinicId, createdAt: { gte: previous.start, lt: previous.end }, OR: HAS_ORIGIN }, select: ORIGIN_SELECT, take: 5000 }),
  ]);
  if (!cur.length && !prev.length) return [];
  // Pacientes nuevos: no tenían ninguna cita reservada antes del período.
  const ids = Array.from(new Set(cur.map((r) => r.patientId)));
  const returning = ids.length
    ? new Set(
        (await prisma.appointment.findMany({ where: { clinicId, patientId: { in: ids }, createdAt: { lt: current.start } }, select: { patientId: true }, distinct: ["patientId"] })).map((r) => r.patientId)
      )
    : new Set<string>();
  const firstTimers = new Set(ids.filter((id) => !returning.has(id)));
  return campaignStats(cur as OriginRow[], prev as OriginRow[], firstTimers);
}

export async function getReportes(clinicId: string, periodo: Periodo, now = new Date()) {
  const n = DAYS[periodo];
  const today = todayString(now);
  const current = rangeOf(addDaysToDateString(today, -(n - 1)), today);
  const previous = rangeOf(addDaysToDateString(current.from, -n), addDaysToDateString(current.from, -1));

  const [clinic, boxes] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { openingTime: true, closingTime: true } }),
    prisma.box.count({ where: { clinicId, isActive: true } }),
  ]);
  const dayMinutes = Math.max(0, minutesOf(clinic?.closingTime, 20 * 60) - minutesOf(clinic?.openingTime, 8 * 60));
  const [cur, prev, byResource, campaigns] = await Promise.all([
    metrics(clinicId, current, boxes, dayMinutes),
    metrics(clinicId, previous, boxes, dayMinutes),
    // PA11: ocupación por box, sala y equipo en el período (misma capacidad que la ocupación de boxes).
    // La ocupación por recurso es un detalle: si falla, el resto del reporte se muestra igual (y queda en el registro).
    ResourceService.occupancy(clinicId, current.start, current.end, dayMinutes * workingDays(current)).catch((error) => {
      console.error("[reportes] no se pudo calcular la ocupación por recurso", error);
      return [];
    }),
    byCampaign(clinicId, current, previous),
  ]);

  // F-044: retención = de los atendidos en el período anterior, cuántos volvieron en este (y lo mismo un período atrás).
  const beforePrevious = rangeOf(addDaysToDateString(previous.from, -n), addDaysToDateString(previous.from, -1));
  cur.retention = retentionRate(prev.attendedIds, cur.attendedIds);
  prev.retention = retentionRate(await attendedPatients(clinicId, beforePrevious), prev.attendedIds);

  // Por profesional: atendidas, inasistencias y canceladas, con las atendidas del período anterior.
  const doctorIds = Array.from(new Set([...cur.perDoctor, ...prev.perDoctor].map((x) => x.doctorId)));
  const doctors = doctorIds.length
    ? await prisma.user.findMany({ where: { id: { in: doctorIds } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } })
    : [];
  const pick = (rows: typeof cur.perDoctor, id: string, s: string) => rows.find((x) => x.doctorId === id && x.status === s)?._count._all ?? 0;
  const byDoctor = doctorIds
    .map((id) => {
      const d = doctors.find((x) => x.id === id);
      return {
        doctorId: id,
        name: personName(d?.profile, d?.email ?? "Profesional"),
        completed: pick(cur.perDoctor, id, "COMPLETED"),
        completedPrev: pick(prev.perDoctor, id, "COMPLETED"),
        noShow: pick(cur.perDoctor, id, "NO_SHOW"),
        cancelled: pick(cur.perDoctor, id, "CANCELLED"),
      };
    })
    .sort((a, b) => b.completed - a.completed);

  const strip = ({ perDoctor: _p, attendedIds: _a, ...rest }: typeof cur) => {
    void _p;
    void _a;
    return rest;
  };
  return { periodo, current: { from: current.from, to: current.to }, previous: { from: previous.from, to: previous.to }, kpis: strip(cur), prev: strip(prev), byDoctor, byResource, byCampaign: campaigns, boxes };
}

export type ReportesData = Awaited<ReturnType<typeof getReportes>>;

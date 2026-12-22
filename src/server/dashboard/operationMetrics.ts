/** Consultas de los widgets de insumos, equipos, eventos, sala kine y sucursales. Las reglas están en src/lib/dashboard/operationMetrics.ts. */
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import type { MetricResult } from "@/lib/dashboard/catalog";
import { USAGE_DAYS, branchRows, equipmentBreakdown, forgottenSince, kineRoomRows, runningOutRows, upcomingEventRows, withoutNextRows } from "@/lib/dashboard/operationMetrics";
import type { EventFrequency } from "@/lib/events/recurrence";
import { isKine } from "@/lib/sala-kine/salaKine";
import { getReportes } from "@/server/reportes/ReportesService";
import { MaintenanceService } from "@/server/resources/MaintenanceService";
import { adminClinicIds } from "@/server/sucursales/SucursalesService";

const DAY = 86_400_000;
const MAX_ROWS = 40;
const nameOf = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}`.trim() : "");
const list = (rows: Extract<MetricResult, { shape: "list" }>["rows"], total = rows.length): MetricResult => ({ shape: "list", total, rows: rows.slice(0, MAX_ROWS) });
const missing = (why: string): MetricResult => ({ shape: "list", total: 0, rows: [], unavailable: why });

export async function suppliesRunningOut(clinicId: string, now: Date): Promise<MetricResult> {
  const [products, moves] = await Promise.all([
    prisma.inventoryProduct.findMany({
      where: { clinicId, archived: false },
      select: { id: true, name: true, unit: true, minStock: true, createdAt: true, stocks: { select: { quantity: true, expiresAt: true } } },
    }),
    prisma.inventoryMovement.findMany({
      where: { clinicId, kind: { in: ["OUT", "ADJUST"] }, createdAt: { gte: new Date(now.getTime() - USAGE_DAYS * DAY), lte: now } },
      select: { productId: true, kind: true, quantity: true },
    }),
  ]);
  if (!products.length) return missing("Agrega tus insumos en Inventario y aquí verás cuáles se acaban.");
  return list(runningOutRows(products, moves, now));
}

export async function equipmentStatus(clinicId: string, now: Date): Promise<MetricResult> {
  const items = await MaintenanceService.schedule(clinicId, chileDateString(now));
  const result: MetricResult = { shape: "breakdown", total: items.length, items: equipmentBreakdown(items.map((i) => i.state)) };
  return items.length ? result : { ...result, unavailable: "Anota cada cuánto se revisa cada equipo en Equipos y mantención." };
}

export async function upcomingEvents(clinicId: string, now: Date): Promise<MetricResult> {
  const events = await prisma.clinicEvent.findMany({
    where: { clinicId, status: "SCHEDULED", OR: [{ frequency: { not: "NONE" } }, { endAt: { gt: now } }] },
    select: { id: true, title: true, startAt: true, endAt: true, frequency: true, capacity: true },
  });
  if (!events.length) return list([]);
  const registrations = await prisma.clinicEventRegistration.findMany({
    where: { eventId: { in: events.map((e) => e.id) }, status: { not: "CANCELLED" }, occurrenceAt: { gte: new Date(now.getTime() - 60 * DAY) } },
    select: { eventId: true, occurrenceAt: true, status: true },
  });
  return list(upcomingEventRows(events.map((e) => ({ ...e, frequency: e.frequency as EventFrequency })), registrations, now));
}

export async function kineRoom(clinicId: string, now: Date): Promise<MetricResult> {
  const today = chileDateString(now);
  const doctors = await prisma.clinicMembership.findMany({
    where: { clinicId, status: "ACTIVE", user: { role: "DOCTOR", status: "ACTIVE" } },
    select: { userId: true, user: { select: { doctorProfile: { select: { specialty: true, profession: { select: { name: true } } } } } } },
  });
  const kines = doctors.filter((d) => isKine(d.user.doctorProfile?.profession?.name ?? d.user.doctorProfile?.specialty)).map((d) => d.userId);
  if (!kines.length) return missing("Aparece cuando alguien del equipo tiene la profesión o especialidad de kinesiología.");
  const rows = await prisma.appointment.findMany({
    where: {
      clinicId,
      doctorId: { in: kines },
      status: { in: ["SCHEDULED", "CONFIRMED"] },
      startAt: { gte: chileLocalToDate(today, "00:00"), lt: chileLocalToDate(addDaysToDateString(today, 1), "00:00") },
    },
    select: {
      id: true, doctorId: true, status: true, arrivedAt: true, startAt: true, endAt: true,
      patient: { select: { firstName: true, lastName: true } },
      doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
      box: { select: { name: true } },
    },
  });
  const board = kineRoomRows(rows.map((a) => ({ ...a, patient: nameOf(a.patient), doctor: nameOf(a.doctor.profile), box: a.box?.name ?? "" })), now);
  return list(board.rows, board.inRoom);
}

export async function patientsWithoutNext(clinicId: string, now: Date): Promise<MetricResult> {
  const since = chileLocalToDate(forgottenSince(now), "00:00");
  const plans = await prisma.treatmentPlan.findMany({
    where: {
      clinicId,
      status: "ACTIVE",
      patient: { isActive: true },
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        { OR: [{ createdAt: { gte: since } }, { appointments: { some: { startAt: { gte: since } } } }] },
      ],
      appointments: { none: { startAt: { gte: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } } },
    },
    select: {
      name: true,
      patientId: true,
      patient: { select: { firstName: true, lastName: true, phone: true } },
      appointments: { where: { status: "COMPLETED" }, orderBy: { startAt: "desc" }, take: 1, select: { startAt: true } },
    },
    take: 500,
  });
  return list(withoutNextRows(plans.map((p) => ({ patientId: p.patientId, patient: nameOf(p.patient), phone: p.patient.phone, plan: p.name, lastAt: p.appointments[0]?.startAt ?? null })), now));
}

/** Solo las sedes donde la persona trabaja; las mismas cifras de Reportes y Sucursales (últimos 30 días). */
export async function branchComparison(userId: string | null, now: Date): Promise<MetricResult> {
  const ids = userId ? await adminClinicIds(userId) : [];
  if (ids.length < 2) return missing("Aparece cuando tienes acceso a más de una sucursal.");
  const [clinics, reports] = await Promise.all([
    prisma.clinic.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    Promise.all(ids.map((id) => getReportes(id, "mes", now))),
  ]);
  const names = new Map(clinics.map((c) => [c.id, c.name]));
  return list(branchRows(ids.map((id, i) => ({ id, name: names.get(id) ?? "Sucursal", income: reports[i].kpis.income, previousIncome: reports[i].prev.income, occupancy: reports[i].kpis.occupancy }))));
}

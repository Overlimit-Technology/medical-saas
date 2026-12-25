import type { AppointmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BLANK_VISIT } from "@/server/clinical/visitState";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { canUseCaja, type AccessContext } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { loadMoneyRows } from "@/server/cash/moneyRowsService";
import { sumRows } from "@/lib/cash/moneyRows";
import { VacationsService } from "@/server/vacations/VacationsService";
import { TareasService } from "@/server/tareas/TareasService";
import { aiConnected } from "@/server/ai";
import { incidentsEnabled } from "@/server/quality/AdverseEventsService";
import { EventsService } from "@/server/events/EventsService";

/**
 * Datos de la estructura base (barra lateral y widget): contadores de lo que espera acción.
 * Todo filtra por la sede activa y por lo que la persona puede ver. Ningún dato clínico.
 */

export type ShellSession = AccessContext & { userId: string; clinicId: string; role: string };

export function dayRange(dateStr: string) {
  return { start: chileLocalToDate(dateStr, "00:00"), end: chileLocalToDate(addDaysToDateString(dateStr, 1), "00:00") };
}

export function todayString(now = new Date()) {
  return chileDateString(now);
}

const ACTIVE: AppointmentStatus[] = ["SCHEDULED", "CONFIRMED", "COMPLETED"];

/** Citas de hoy que ya empezaron o ya llegaron y siguen sin cobrar (lo que la caja tiene pendiente ahora). */
export async function pendingChargesToday(clinicId: string, now = new Date()) {
  const { start, end } = dayRange(todayString(now));
  return prisma.appointment.findMany({
    where: {
      clinicId,
      startAt: { gte: start, lt: end },
      status: { in: ACTIVE },
      paymentStatus: "PENDING",
      OR: [{ startAt: { lte: now } }, { arrivedAt: { not: null } }, { status: "COMPLETED" }],
    },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      startAt: true,
      endAt: true,
      status: true,
      arrivedAt: true,
      patient: { select: { id: true, firstName: true, lastName: true } },
      doctor: { select: { profile: { select: { firstName: true, lastName: true } }, email: true } },
      box: { select: { name: true } },
    },
  });
}

/** Total cobrado en caja (cobrado + ingresos manuales − egresos) de un día. Caja por turno y antigua sin duplicar (1.2). */
export async function cashTotal(clinicId: string, dateStr: string) {
  const { start, end } = dayRange(dateStr);
  const rows = await loadMoneyRows(clinicId, start, end);
  const income = sumRows(rows.collected) + sumRows(rows.manualIn);
  const expense = sumRows(rows.cashOut);
  return { income, expense, net: income - expense, paidCount: rows.paidCount };
}

export async function getShellSummary(session: ShellSession, now = new Date()) {
  const today = todayString(now);
  const { start: todayStart, end: todayEnd } = dayRange(today);
  const dayAfterTomorrow = dayRange(addDaysToDateString(today, 1)).end;
  const isDoctor = session.role === "DOCTOR";
  const isAdmin = session.role === "ADMIN" || session.isSuperAdmin === true;
  const canAgenda = hasPermission(session.role, session.permissions, "AGENDA", session.isSuperAdmin === true);
  const caja = canUseCaja(session);

  const scope = { clinicId: session.clinicId, ...(isDoctor ? { doctorId: session.userId } : {}) };

  const [agendaUnconfirmed, todayTotal, todaySeen, inBoxNow, pending, cash, openRecords, nextAppointment, vacations, tasksDue] =
    await Promise.all([
      !isDoctor && canAgenda
        ? prisma.appointment.count({
            where: { clinicId: session.clinicId, status: "SCHEDULED", startAt: { gte: now, lt: dayAfterTomorrow } },
          })
        : Promise.resolve(0),
      canAgenda || isDoctor
        ? prisma.appointment.count({ where: { ...scope, startAt: { gte: todayStart, lt: todayEnd }, status: { in: [...ACTIVE, "NO_SHOW"] } } })
        : Promise.resolve(0),
      canAgenda || isDoctor
        ? prisma.appointment.count({ where: { ...scope, startAt: { gte: todayStart, lt: todayEnd }, status: "COMPLETED" } })
        : Promise.resolve(0),
      canAgenda || isDoctor
        ? prisma.appointment.count({
            where: { ...scope, startAt: { lte: now }, endAt: { gt: now }, status: { in: ["SCHEDULED", "CONFIRMED"] }, arrivedAt: { not: null } },
          })
        : Promise.resolve(0),
      caja ? pendingChargesToday(session.clinicId, now) : Promise.resolve([]),
      caja ? cashTotal(session.clinicId, today) : Promise.resolve(null),
      isDoctor
        ? prisma.clinicalVisit.count({
            where: {
              clinicId: session.clinicId,
              doctorId: session.userId,
              startedAt: { gte: new Date(now.getTime() - 30 * 86400000) },
              closedAt: null,
              observations: { none: { status: "FINAL" } },
              NOT: BLANK_VISIT,
            },
          })
        : Promise.resolve(0),
      isDoctor
        ? prisma.appointment.findFirst({
            where: { ...scope, startAt: { gte: new Date(now.getTime() - 15 * 60000), lt: todayEnd }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
            orderBy: { startAt: "asc" },
            select: { id: true, startAt: true, patient: { select: { firstName: true, lastName: true } } },
          })
        : Promise.resolve(null),
      isAdmin ? VacationsService.listByClinic(session.clinicId) : Promise.resolve([]),
      TareasService.dueCount({ ...session, permissions: session.permissions ?? [] }, now).catch(() => 0),
    ]);
  const eventsUpcoming = await EventsService.upcomingCount(session.clinicId, now).catch(() => 0);

  const incidents = await incidentsEnabled(session.clinicId).catch(() => false);

  return {
    today,
    incidentsEnabled: incidents,
    dictationEnabled: aiConnected(),
    counters: {
      agendaUnconfirmed,
      cajaPending: pending.length,
      openRecords,
      vacationRequests: vacations.filter((v) => v.status === "pending").length,
      tasksDue,
      eventsUpcoming,
    },
    progress: canAgenda || isDoctor ? { seen: todaySeen, total: todayTotal, inBoxNow } : null,
    cash: cash ? { net: cash.net, pendingCount: pending.length } : null,
    nextAppointment: nextAppointment
      ? {
          id: nextAppointment.id,
          startAt: nextAppointment.startAt.toISOString(),
          patientShortName: `${nextAppointment.patient.firstName} ${nextAppointment.patient.lastName.charAt(0)}.`,
        }
      : null,
  };
}

export type ShellSummary = Awaited<ReturnType<typeof getShellSummary>>;

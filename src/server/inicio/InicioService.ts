import type { AppointmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { canUseCaja } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { VacationsService } from "@/server/vacations/VacationsService";
import { TareasService } from "@/server/tareas/TareasService";
import { cashTotal, dayRange, pendingChargesToday, todayString, type ShellSession } from "@/server/shell/ShellService";

/**
 * Datos del Inicio de cada rol (arquitectura.md, sección 4). Solo datos reales de la sede activa:
 * si algo no se puede calcular se devuelve null y la pantalla muestra un estado vacío.
 * El Inicio no lee contenido clínico (diagnósticos, evoluciones): solo agenda, caja y equipo.
 */

const personName = (p: { firstName: string; lastName: string } | null | undefined, fallback = "") =>
  p ? `${p.firstName} ${p.lastName}`.trim() : fallback;

const minutesOf = (hhmm: string | null | undefined, fallback: number) => {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return fallback;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const appointmentSelect = {
  id: true,
  startAt: true,
  endAt: true,
  status: true,
  paymentStatus: true,
  arrivedAt: true,
  doctorId: true,
  patient: { select: { id: true, firstName: true, lastName: true } },
  doctor: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } },
  box: { select: { id: true, name: true } },
} as const;

export function serializeAppointment(a: {
  id: string;
  startAt: Date;
  endAt: Date;
  status: AppointmentStatus;
  paymentStatus: string;
  arrivedAt: Date | null;
  patient: { id: string; firstName: string; lastName: string };
  doctor: { id: string; email: string; profile: { firstName: string; lastName: string } | null };
  box: { id: string; name: string };
}) {
  return {
    id: a.id,
    startAt: a.startAt.toISOString(),
    endAt: a.endAt.toISOString(),
    status: a.status,
    paymentStatus: a.paymentStatus,
    arrived: Boolean(a.arrivedAt),
    patientId: a.patient.id,
    patientName: personName(a.patient),
    doctorId: a.doctor.id,
    doctorName: personName(a.doctor.profile, a.doctor.email),
    boxName: a.box.name,
  };
}

export type InicioAppointment = ReturnType<typeof serializeAppointment>;

async function onlineBookingsToConfirm(clinicId: string, now: Date) {
  const alerts = await prisma.internalAlert.findMany({
    where: { clinicId, title: "Nueva reserva online", referenceType: "APPOINTMENT", createdAt: { gte: new Date(now.getTime() - 14 * 86400000) } },
    select: { referenceId: true },
  });
  const ids = alerts.map((a) => a.referenceId).filter((v): v is string => Boolean(v));
  if (ids.length === 0) return [];
  const rows = await prisma.appointment.findMany({
    where: { id: { in: ids }, clinicId, status: "SCHEDULED", startAt: { gte: now } },
    orderBy: { startAt: "asc" },
    take: 5,
    select: appointmentSelect,
  });
  return rows.map(serializeAppointment);
}

/** Cobrado neto (pagos pagados + ingresos − egresos) entre dos días de Chile, inclusive. */
async function sumPaidFor(clinicId: string, fromStr: string, toStrInclusive: string) {
  const from = dayRange(fromStr).start;
  const to = dayRange(toStrInclusive).end;
  const [payments, movements] = await Promise.all([
    prisma.paymentHistory.aggregate({
      _sum: { amount: true },
      where: { status: "PAID", recordedAt: { gte: from, lt: to }, patientTreatment: { patient: { clinicId: clinicId } } },
    }),
    prisma.cashMovement.groupBy({
      by: ["type"],
      _sum: { amount: true },
      where: { clinicId: clinicId, recordedAt: { gte: from, lt: to } },
    }),
  ]);
  const income = movements.find((x) => x.type === "INCOME")?._sum.amount ?? 0;
  const expense = movements.find((x) => x.type === "EXPENSE")?._sum.amount ?? 0;
  return Number(payments._sum.amount ?? 0) + Number(income) - Number(expense);
}

/** Mes anterior a `today` ("AAAA-MM") y su nombre. */
function previousMonth(today: string) {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const label = new Intl.DateTimeFormat("es-CL", { month: "long", timeZone: "UTC" }).format(d);
  return { key, label, start: `${key}-01`, end: `${today.slice(0, 7)}-01` };
}

/** Inicio "Finanzas" (perfil Contador, sesión 8): ingresos comparados y estado de la liquidación del mes pasado. */
async function financeData(clinicId: string, today: string) {
  const [y, m] = today.split("-").map(Number);
  const dayOfMonth = Number(today.split("-")[2]);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const prev = previousMonth(today);
  const prevMonthDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const prevMonthSameDay = addDaysToDateString(prev.start, Math.min(dayOfMonth, prevMonthDays) - 1);
  const [incomeToday, incomeLastWeek, incomeMonth, incomePrevMonth, sessions, notified, invoicesOpen] = await Promise.all([
    sumPaidFor(clinicId, today, today),
    sumPaidFor(clinicId, addDaysToDateString(today, -7), addDaysToDateString(today, -7)),
    sumPaidFor(clinicId, monthStart, today),
    sumPaidFor(clinicId, prev.start, prevMonthSameDay),
    prisma.appointment.count({ where: { clinicId, status: "COMPLETED", startAt: { gte: dayRange(prev.start).start, lt: dayRange(prev.end).start } } }),
    prisma.professionalInvoice.count({ where: { clinicId, month: prev.key, notifiedAt: { not: null } } }),
    prisma.professionalInvoice.count({ where: { clinicId, month: prev.key, status: { in: ["PENDING", "ISSUED"] } } }),
  ]);
  return {
    kpis: { incomeToday: { value: incomeToday, previous: incomeLastWeek }, incomeMonth: { value: incomeMonth, previous: incomePrevMonth } },
    payouts: { monthKey: prev.key, monthLabel: prev.label, sessions, closed: notified > 0, invoicesOpen },
  };
}

/** Inicio "Comercial" (perfil Marketing, sesión 8): interesados nuevos, calientes y seguimientos de hoy. */
async function comercialData(clinicId: string, now: Date, todayEnd: Date) {
  const weekAgo = new Date(now.getTime() - 7 * 86400000);
  const [active, newWeek, hot, followUps] = await Promise.all([
    prisma.crmLead.count({ where: { clinicId, archived: false } }),
    prisma.crmLead.count({ where: { clinicId, archived: false, createdAt: { gte: weekAgo } } }),
    prisma.crmLead.count({ where: { clinicId, archived: false, OR: [{ aiTemperature: "HOT" }, { priority: "urgent" }] } }),
    prisma.crmLead.count({ where: { clinicId, archived: false, followUpDate: { lt: todayEnd } } }),
  ]);
  return { active, newWeek, hot, followUps };
}

export async function getInicio(session: ShellSession, firstName: string, now = new Date()) {
  const today = todayString(now);
  const { start, end } = dayRange(today);
  const isDoctor = session.role === "DOCTOR";
  const isAdmin = session.role === "ADMIN" || session.isSuperAdmin === true;
  const canAgenda = hasPermission(session.role, session.permissions, "AGENDA", session.isSuperAdmin === true);
  const caja = canUseCaja(session);

  const clinic = await prisma.clinic.findUnique({
    where: { id: session.clinicId },
    select: { name: true, city: true, openingTime: true, closingTime: true },
  });

  // Sesión 8: Inicio según el perfil (cargo) de la persona en esta sede.
  const access = await prisma.user.findUnique({ where: { id: session.userId }, select: { accessProfile: { select: { clinicId: true, homeVariant: true } } } });
  const profileVariant = access?.accessProfile && access.accessProfile.clinicId === session.clinicId ? access.accessProfile.homeVariant : null;
  // QA sesión 10: sin perfil asignado, quien no tiene Agenda pero sí Caja (p. ej. un Contador) ve el Inicio de Finanzas
  // en vez de una recepción vacía.
  const variant = profileVariant ?? (!isAdmin && session.role !== "DOCTOR" && !canAgenda && caja ? "finanzas" : null);

  // Tareas de hoy (sesión 7): las mías vencidas y de hoy, para todos los roles.
  const tasks = await TareasService.today({ ...session, permissions: session.permissions ?? [] }, now).catch(() => ({ total: 0, items: [] }));

  const base = {
    tasks,
    firstName,
    clinicName: clinic?.name ?? "",
    clinicCity: clinic?.city ?? null,
    today,
    nowIso: now.toISOString(),
  };

  if (isDoctor) {
    const [mine, openVisits] = await Promise.all([
      prisma.appointment.findMany({
        where: { clinicId: session.clinicId, doctorId: session.userId, startAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
        orderBy: { startAt: "asc" },
        select: appointmentSelect,
      }),
      prisma.clinicalVisit.findMany({
        where: {
          clinicId: session.clinicId,
          doctorId: session.userId,
          startedAt: { gte: new Date(now.getTime() - 30 * 86400000) },
          observations: { none: { status: "FINAL" } },
        },
        orderBy: { startedAt: "desc" },
        take: 6,
        select: { id: true, startedAt: true, appointmentId: true, patient: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    const today = mine.map(serializeAppointment);
    const next = today.find((a) => (a.status === "SCHEDULED" || a.status === "CONFIRMED") && new Date(a.endAt) > now) ?? null;
    return {
      ...base,
      role: "DOCTOR" as const,
      doctor: {
        today,
        next,
        seen: today.filter((a) => a.status === "COMPLETED").length,
        openRecords: openVisits.map((v) => ({
          id: v.id,
          startedAt: v.startedAt.toISOString(),
          appointmentId: v.appointmentId,
          patientName: personName(v.patient),
        })),
      },
    };
  }

  const tomorrowEnd = dayRange(addDaysToDateString(today, 1)).end;
  const [todayAppointments, unconfirmed, pending, cashToday, bookings] = await Promise.all([
    canAgenda
      ? prisma.appointment.findMany({
          where: { clinicId: session.clinicId, startAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
          orderBy: { startAt: "asc" },
          select: appointmentSelect,
        })
      : Promise.resolve([]),
    canAgenda ? prisma.appointment.count({ where: { clinicId: session.clinicId, status: "SCHEDULED", startAt: { gte: now, lt: tomorrowEnd } } }) : Promise.resolve(0),
    caja ? pendingChargesToday(session.clinicId, now) : Promise.resolve([]),
    caja ? cashTotal(session.clinicId, today) : Promise.resolve(null),
    canAgenda ? onlineBookingsToConfirm(session.clinicId, now) : Promise.resolve([]),
  ]);

  const lanesMap = new Map<string, { doctorId: string; doctorName: string; items: InicioAppointment[] }>();
  todayAppointments.map(serializeAppointment).forEach((a) => {
    const lane = lanesMap.get(a.doctorId) ?? { doctorId: a.doctorId, doctorName: a.doctorName, items: [] };
    lane.items.push(a);
    lanesMap.set(a.doctorId, lane);
  });

  const reception = {
    canAgenda,
    canCaja: caja,
    unconfirmed,
    lanes: Array.from(lanesMap.values()),
    pending: pending.map((p) => ({
      id: p.id,
      startAt: p.startAt.toISOString(),
      patientName: personName(p.patient),
      doctorName: personName(p.doctor.profile, p.doctor.email),
      boxName: p.box.name,
    })),
    cash: cashToday ? { net: cashToday.net, paidCount: cashToday.paidCount } : null,
    onlineBookings: bookings,
  };

  if (!isAdmin) {
    const finance = variant === "finanzas" && caja ? await financeData(session.clinicId, today) : null;
    const comercial =
      variant === "comercial" && hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin === true)
        ? await comercialData(session.clinicId, now, end)
        : null;
    return { ...base, role: "SECRETARY" as const, variant, reception, finance, comercial };
  }

  // ---- Administrador: indicadores con comparación ----
  const lastWeekSameDay = addDaysToDateString(today, -7);
  const [y, m] = today.split("-").map(Number);
  const dayOfMonth = Number(today.split("-")[2]);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
  const prevMonthStart = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const prevMonthDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const prevMonthSameDay = addDaysToDateString(prevMonthStart, Math.min(dayOfMonth, prevMonthDays) - 1);

  // Semana actual (lunes a hoy) contra el mismo tramo de la semana anterior.
  const weekday = (new Date(Date.UTC(y, m - 1, dayOfMonth)).getUTCDay() + 6) % 7; // 0 = lunes
  const weekStart = addDaysToDateString(today, -weekday);
  const prevWeekStart = addDaysToDateString(weekStart, -7);

  const sumPaid = (fromStr: string, toStrInclusive: string) => sumPaidFor(session.clinicId, fromStr, toStrInclusive);

  const countStatus = (fromStr: string, toStrInclusive: string, status: AppointmentStatus) =>
    prisma.appointment.count({
      where: { clinicId: session.clinicId, status, startAt: { gte: dayRange(fromStr).start, lt: dayRange(toStrInclusive).end } },
    });

  const [incomeToday, incomeLastWeek, incomeMonth, incomePrevMonth, seenWeek, seenPrevWeek, noShowWeek, noShowPrevWeek, boxes, treatments, settings, vacations, doctors] =
    await Promise.all([
      sumPaid(today, today),
      sumPaid(lastWeekSameDay, lastWeekSameDay),
      sumPaid(monthStart, today),
      sumPaid(prevMonthStart, prevMonthSameDay),
      countStatus(weekStart, today, "COMPLETED"),
      countStatus(prevWeekStart, addDaysToDateString(prevWeekStart, weekday), "COMPLETED"),
      countStatus(weekStart, today, "NO_SHOW"),
      countStatus(prevWeekStart, addDaysToDateString(prevWeekStart, weekday), "NO_SHOW"),
      prisma.box.count({ where: { clinicId: session.clinicId, isActive: true } }),
      prisma.treatment.count({ where: { clinicId: session.clinicId } }),
      prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { bookingEnabled: true } }),
      VacationsService.listByClinic(session.clinicId),
      prisma.clinicMembership.count({ where: { clinicId: session.clinicId, status: "ACTIVE", user: { role: "DOCTOR", status: "ACTIVE" } } }),
    ]);

  // Ocupación de boxes hoy: minutos agendados / (boxes activos × horario de la sede).
  const openMin = minutesOf(clinic?.openingTime, 8 * 60);
  const closeMin = minutesOf(clinic?.closingTime, 20 * 60);
  const capacity = boxes * Math.max(0, closeMin - openMin);
  const bookedMin = todayAppointments
    .filter((a) => a.status !== "NO_SHOW")
    .reduce((s, a) => s + Math.max(0, (a.endAt.getTime() - a.startAt.getTime()) / 60000), 0);
  const occupancy = capacity > 0 ? Math.min(100, Math.round((bookedMin / capacity) * 100)) : null;

  const health: { key: string; label: string; href: string }[] = [];
  if (boxes === 0) health.push({ key: "boxes", label: "La sede no tiene boxes: no se pueden agendar citas", href: "/configuracion/boxes" });
  if (doctors === 0) health.push({ key: "doctors", label: "No hay profesionales activos en esta sede", href: "/equipo" });
  if (treatments === 0) health.push({ key: "treatments", label: "No hay tratamientos con precio: no se puede cobrar", href: "/configuracion/tratamientos" });
  if (!settings?.bookingEnabled) health.push({ key: "booking", label: "La reserva online está apagada", href: "/configuracion" });

  const pendingVacations = vacations
    .filter((v) => v.status === "pending")
    .slice(0, 5)
    .map((v) => ({ id: v.id, userName: v.userName, startDate: v.startDate, endDate: v.endDate }));

  return {
    ...base,
    role: "ADMIN" as const,
    reception,
    admin: {
      kpis: {
        incomeToday: { value: incomeToday, previous: incomeLastWeek },
        incomeMonth: { value: incomeMonth, previous: incomePrevMonth },
        seenWeek: { value: seenWeek, previous: seenPrevWeek },
        noShowWeek: { value: noShowWeek, previous: noShowPrevWeek },
        boxOccupancy: occupancy,
      },
      health,
      pendingVacations,
      vacationRequests: vacations.filter((v) => v.status === "pending").length,
      monthLabel: chileDateString(now).slice(0, 7),
    },
  };
}

export type InicioData = Awaited<ReturnType<typeof getInicio>>;

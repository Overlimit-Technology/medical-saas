import { prisma } from "@/lib/prisma";
import { BLANK_VISIT, CLOSED_VISIT, NO_SHOW_VISIT } from "@/server/clinical/visitState";
import { appointmentSelect, serializeAppointment } from "@/server/inicio/InicioService";
import { dayRange, todayString, type ShellSession } from "@/server/shell/ShellService";

const personName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/**
 * Lo que el Profesional necesita para atender (sesión 6): próximo paciente, sus pacientes de hoy
 * y las atenciones que empezó y no cerró (sin observación FINAL, últimos 30 días; mismo criterio
 * que el contador de la barra lateral). Solo nombres y horas: nada clínico.
 */
export async function getAtenciones(session: ShellSession, now = new Date()) {
  const { start, end } = dayRange(todayString(now));
  const since = new Date(now.getTime() - 30 * 86400000);
  const [mine, open, recent] = await Promise.all([
    prisma.appointment.findMany({
      where: { clinicId: session.clinicId, doctorId: session.userId, startAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      orderBy: { startAt: "asc" },
      select: appointmentSelect,
    }),
    prisma.clinicalVisit.findMany({
      where: { clinicId: session.clinicId, doctorId: session.userId, startedAt: { gte: since }, closedAt: null, observations: { none: { status: "FINAL" } }, NOT: BLANK_VISIT },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: { id: true, startedAt: true, appointmentId: true, patientId: true, patient: { select: { firstName: true, lastName: true } } },
    }),
    prisma.clinicalVisit.findMany({
      where: { clinicId: session.clinicId, doctorId: session.userId, startedAt: { gte: since }, AND: [CLOSED_VISIT, { NOT: NO_SHOW_VISIT }] },
      orderBy: { startedAt: "desc" },
      take: 10,
      select: { id: true, startedAt: true, appointmentId: true, patientId: true, patient: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  const today = mine.map(serializeAppointment);
  const next = today.find((a) => (a.status === "SCHEDULED" || a.status === "CONFIRMED") && new Date(a.endAt) > now) ?? null;
  const visit = (v: (typeof open)[number]) => ({ id: v.id, startedAt: v.startedAt.toISOString(), appointmentId: v.appointmentId, patientId: v.patientId, patientName: personName(v.patient) });
  return { now: now.toISOString(), next, today, open: open.map(visit), recent: recent.map(visit) };
}

export type AtencionesData = Awaited<ReturnType<typeof getAtenciones>>;

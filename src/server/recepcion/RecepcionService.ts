import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { canUseCaja } from "@/lib/navigation";
import { chileDateString, chileLocalToDate, addDaysToDateString } from "@/lib/chileTime";

type Session = { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };

/** Etapa de una cita en el día, deducida de hechos guardados (no cambia AppointmentStatus). */
export type Stage = "SCHEDULED" | "CONFIRMED" | "WAITING" | "CALLED" | "IN_ATTENTION" | "COMPLETED" | "NO_SHOW" | "CANCELLED";

export function stageOf(a: { status: string; arrivedAt: Date | null; calledAt: Date | null; inAttentionAt: Date | null }): Stage {
  if (a.status === "CANCELLED") return "CANCELLED";
  if (a.status === "NO_SHOW") return "NO_SHOW";
  if (a.status === "COMPLETED") return "COMPLETED";
  if (a.inAttentionAt) return "IN_ATTENTION";
  if (a.calledAt) return "CALLED";
  if (a.arrivedAt) return "WAITING";
  return a.status === "CONFIRMED" ? "CONFIRMED" : "SCHEDULED";
}

const name = (p: { firstName: string; lastName: string } | null | undefined, fallback = "") => (p ? `${p.firstName} ${p.lastName}`.trim() : fallback);

/**
 * Datos del panel de recepción: citas de hoy con su etapa, profesionales e indicadores.
 * El Profesional solo recibe sus propias citas. Solo datos administrativos (nada clínico).
 */
export async function receptionPanel(session: Session, now = new Date()) {
  const sa = session.isSuperAdmin === true;
  const canAgenda = hasPermission(session.role, session.permissions, "AGENDA", sa);
  const isDoctor = session.role === "DOCTOR";
  if (!canAgenda && !(isDoctor && hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa))) throw new Error("Acceso denegado.");

  const today = chileDateString(now);
  const from = chileLocalToDate(today, "00:00");
  const to = chileLocalToDate(addDaysToDateString(today, 1), "00:00");
  const rows = await prisma.appointment.findMany({
    where: { clinicId: session.clinicId, startAt: { gte: from, lt: to }, ...(isDoctor ? { doctorId: session.userId } : {}) },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      startAt: true,
      endAt: true,
      status: true,
      paymentStatus: true,
      arrivedAt: true,
      delayMinutes: true,
      calledAt: true,
      inAttentionAt: true,
      doctorId: true,
      patient: { select: { id: true, firstName: true, lastName: true } },
      doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
      box: { select: { name: true } },
    },
  });

  const appointments = rows.map((a) => ({
    id: a.id,
    startAt: a.startAt.toISOString(),
    endAt: a.endAt.toISOString(),
    stage: stageOf(a),
    paymentStatus: a.paymentStatus,
    arrivedAt: a.arrivedAt?.toISOString() ?? null,
    calledAt: a.calledAt?.toISOString() ?? null,
    inAttentionAt: a.inAttentionAt?.toISOString() ?? null,
    delayMinutes: a.delayMinutes,
    patientId: a.patient.id,
    patientName: name(a.patient),
    doctorId: a.doctorId,
    doctorName: name(a.doctor.profile, a.doctor.email),
    boxName: a.box.name,
  }));

  const doctors = Array.from(new Map(appointments.map((a) => [a.doctorId, { id: a.doctorId, name: a.doctorName }])).values()).sort((a, b) => a.name.localeCompare(b.name));
  const count = (...stages: Stage[]) => appointments.filter((a) => stages.includes(a.stage)).length;
  const active = appointments.filter((a) => a.stage !== "CANCELLED");

  return {
    now: now.toISOString(),
    today,
    appointments,
    doctors,
    kpis: {
      total: active.length,
      confirmed: count("CONFIRMED"),
      unconfirmed: count("SCHEDULED"),
      waiting: count("WAITING", "CALLED"),
      inAttention: count("IN_ATTENTION"),
      completed: count("COMPLETED"),
      noShow: count("NO_SHOW"),
      cancelled: count("CANCELLED"),
      toCharge: canUseCaja(session) ? active.filter((a) => a.paymentStatus === "PENDING" && (a.arrivedAt || new Date(a.startAt) <= now) && a.stage !== "NO_SHOW").length : null,
    },
    can: {
      // Marcar llegada, confirmar y no asistió: recepción y administración.
      reception: !isDoctor && canAgenda,
      // Llamar y pasar a atención: el profesional de la cita (o el Administrador).
      attend: isDoctor || session.role === "ADMIN" || sa,
      charge: canUseCaja(session),
    },
  };
}

export type ReceptionPanelData = Awaited<ReturnType<typeof receptionPanel>>;
export type ReceptionAppointment = ReceptionPanelData["appointments"][number];

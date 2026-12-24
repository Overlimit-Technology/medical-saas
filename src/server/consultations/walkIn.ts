import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { AuditService } from "@/server/audit/AuditService";
import { dayRange, todayString } from "@/server/shell/ShellService";

const MINUTE = 60_000;
const ACTIVE = ["SCHEDULED", "CONFIRMED"] as const;

/**
 * Atención sin cita: se elige a la persona y se entra directo a la consulta. Por debajo queda una cita a esta hora, así
 * sale en la agenda, en la caja y en su ficha como cualquier otra. Si ya tenía hora hoy con ese profesional, es esa.
 */
export async function openWalkIn(
  input: { clinicId: string; doctorId: string; patientId: string; /** Una que quedó abierta sin cita y se quiere continuar. */ visitId?: string | null },
  now = new Date(),
): Promise<{ appointmentId: string; created: boolean }> {
  const { clinicId, doctorId, patientId } = input;
  const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId, isActive: true }, select: { firstName: true, lastName: true } });
  if (!patient) throw new Error("No encontramos a esa persona en esta clínica.");

  const result = await prisma.$transaction(
    async (tx) => {
      // Dos toques seguidos no crean dos citas.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`walkin:${doctorId}:${patientId}`}))::text AS locked`;
      const loose = await tx.clinicalVisit.findFirst({
        where: {
          clinicId,
          doctorId,
          patientId,
          closedAt: null,
          observations: { none: { status: { not: "PRELIMINARY" } } },
          ...(input.visitId ? { id: input.visitId } : { appointmentId: null, startedAt: { gte: dayRange(todayString(now)).start } }),
        },
        orderBy: { startedAt: "desc" },
        select: { id: true, appointmentId: true, startedAt: true },
      });
      if (input.visitId && !loose) throw new Error("Atención no encontrada.");
      if (loose?.appointmentId) return { appointmentId: loose.appointmentId, created: false };

      // Una que quedó abierta conserva su día y su hora.
      const at = loose?.startedAt ?? now;
      const day = dayRange(todayString(at));
      const booked = await tx.appointment.findFirst({
        where: { clinicId, patientId, doctorId, status: { in: [...ACTIVE] }, startAt: { gte: day.start, lt: day.end }, ...(loose ? { clinicalVisits: { none: {} } } : {}) },
        orderBy: { startAt: "asc" },
        select: { id: true },
      });
      const appointmentId = booked?.id ?? (await createNow(tx, { clinicId, doctorId, patientId, at, day }));
      if (loose) await tx.clinicalVisit.update({ where: { id: loose.id }, data: { appointmentId }, select: { id: true } });
      return { appointmentId, created: !booked };
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
  // Atender sin cita también da acceso a la ficha: queda en el registro de seguridad.
  if (result.created) {
    await AuditService.record({
      clinicId,
      actorId: doctorId,
      module: "ficha",
      action: "walk_in_opened",
      entityType: "patient",
      entityId: patientId,
      summary: `Atendió sin cita a ${patient.firstName} ${patient.lastName}`,
      detail: `appointment=${result.appointmentId}`,
      security: true,
    });
  }
  return result;
}

async function createNow(tx: Prisma.TransactionClient, v: { clinicId: string; doctorId: string; patientId: string; at: Date; day: { start: Date; end: Date } }) {
  const { clinicId, doctorId } = v;
  const boxes = await tx.box.findMany({ where: { clinicId, isActive: true }, orderBy: { name: "asc" }, select: { id: true } });
  if (!boxes.length) throw new Error("Falta crear un box para poder atender. Se crea en Configuración › Boxes y salas.");

  // Media hora desde ahora, o hasta su próximo paciente.
  const startAt = new Date(Math.floor(v.at.getTime() / (5 * MINUTE)) * 5 * MINUTE);
  const active = { clinicId, status: { in: [...ACTIVE] } };
  const next = await tx.appointment.findFirst({ where: { ...active, doctorId, startAt: { gt: startAt, lt: new Date(startAt.getTime() + 30 * MINUTE) } }, orderBy: { startAt: "asc" }, select: { startAt: true } });
  const endAt = new Date(Math.max(startAt.getTime() + 5 * MINUTE, next?.startAt.getTime() ?? startAt.getTime() + 30 * MINUTE));

  // El box donde está atendiendo hoy; si no ha atendido, uno libre.
  const mine = await tx.appointment.findMany({ where: { clinicId, doctorId, status: { not: "CANCELLED" }, startAt: { gte: v.day.start, lt: v.day.end } }, orderBy: { startAt: "asc" }, select: { boxId: true, startAt: true } });
  const taken = await tx.appointment.findMany({ where: { ...active, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { doctorId: true, boxId: true } });
  const nearest = [...mine.filter((a) => a.startAt <= startAt).reverse(), ...mine.filter((a) => a.startAt > startAt)];
  const boxId =
    nearest.find((a) => boxes.some((b) => b.id === a.boxId))?.boxId ?? boxes.find((b) => !taken.some((t) => t.boxId === b.id))?.id ?? boxes[0].id;

  const created = await tx.appointment.create({
    data: {
      clinicId,
      doctorId,
      patientId: v.patientId,
      boxId,
      startAt,
      endAt,
      status: "CONFIRMED",
      paymentStatus: "PENDING",
      isOverbook: taken.some((t) => t.doctorId === doctorId || t.boxId === boxId),
      createdBy: doctorId,
      // Ya está adentro: recepción no la ve como «por llegar».
      arrivedAt: v.at,
      calledAt: v.at,
      inAttentionAt: v.at,
    },
    select: { id: true },
  });
  return created.id;
}

import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { overdueControls, type OverdueControl } from "@/lib/treatments/controls";

export type OverdueControlRow = OverdueControl & { patient: { firstName: string; lastName: string; phone: string | null } };

/**
 * CR04 · Controles vencidos de la sede: lee cuándo se hizo cada tratamiento con control (tratamientos registrados
 * y citas atendidas de un plan) y qué pacientes ya tienen hora futura, y aplica la regla pura.
 */
export async function loadOverdueControls(clinicId: string, opts: { now?: Date; today?: string; maxOverdueDays?: number } = {}): Promise<OverdueControlRow[]> {
  const now = opts.now ?? new Date();
  const today = opts.today ?? chileDateString(now);
  const treatments = await prisma.treatment.findMany({
    where: { clinicId, controlEveryDays: { not: null } },
    select: { id: true, name: true, controlEveryDays: true },
  });
  if (!treatments.length) return [];
  const maxOverdue = opts.maxOverdueDays ?? 180;
  const longest = Math.max(...treatments.map((t) => t.controlEveryDays ?? 0));
  const since = chileLocalToDate(addDaysToDateString(today, -(longest + maxOverdue + 1)), "00:00");
  const ids = treatments.map((t) => t.id);

  const [performed, planVisits] = await Promise.all([
    prisma.patientTreatment.findMany({
      where: { treatmentId: { in: ids }, performedAt: { gte: since }, patient: { clinicId, isActive: true } },
      select: { patientId: true, treatmentId: true, performedAt: true },
    }),
    prisma.appointment.findMany({
      where: { clinicId, status: "COMPLETED", startAt: { gte: since, lte: now }, patient: { isActive: true }, treatmentPlan: { treatments: { some: { treatmentId: { in: ids } } } } },
      select: { patientId: true, startAt: true, treatmentPlan: { select: { treatments: { select: { treatmentId: true } } } } },
    }),
  ]);

  const done = [
    ...performed.map((p) => ({ patientId: p.patientId, treatmentId: p.treatmentId, at: p.performedAt })),
    ...planVisits.flatMap((a) => (a.treatmentPlan?.treatments ?? []).map((t) => ({ patientId: a.patientId, treatmentId: t.treatmentId, at: a.startAt }))),
  ];
  if (!done.length) return [];

  const patientIds = Array.from(new Set(done.map((d) => d.patientId)));
  const booked = await prisma.appointment.findMany({
    where: { clinicId, patientId: { in: patientIds }, startAt: { gte: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    select: { patientId: true },
    distinct: ["patientId"],
  });

  const rows = overdueControls({
    treatments: treatments.map((t) => ({ id: t.id, name: t.name, controlEveryDays: t.controlEveryDays ?? 0 })),
    done,
    bookedPatientIds: new Set(booked.map((b) => b.patientId)),
    today,
    maxOverdueDays: maxOverdue,
  });
  if (!rows.length) return [];
  const patients = await prisma.patient.findMany({
    where: { id: { in: Array.from(new Set(rows.map((r) => r.patientId))) } },
    select: { id: true, firstName: true, lastName: true, phone: true },
  });
  const byId = new Map(patients.map((p) => [p.id, p]));
  return rows.flatMap((r) => {
    const p = byId.get(r.patientId);
    return p ? [{ ...r, patient: { firstName: p.firstName, lastName: p.lastName, phone: p.phone } }] : [];
  });
}

import { prisma } from "@/lib/prisma";

export type SeguimientoItem = {
  id: string;
  treatmentId: string;
  treatmentName: string;
  patientId: string;
  patientName: string;
  performedAt: string;
  status: "in_progress" | "completed";
  notes: string | null;
  payments: {
    id: string;
    status: string;
    amount: number;
    recordedAt: string;
  }[];
  totalSessions: number | null;
  completedSessions: number | null;
  frequencyDays: string | null;
  nextAppointment: string | null;
};

export type SeguimientoStats = {
  total: number;
  inProgress: number;
  completed: number;
  pendingPayments: number;
};

const DAYS_ES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function computeFrequencyDays(appointments: { startAt: Date }[]): string | null {
  if (appointments.length === 0) return null;
  const daySet = new Set<number>();
  for (const appt of appointments) daySet.add(appt.startAt.getDay());
  const sorted = Array.from(daySet).sort((a, b) => a - b);
  const names = sorted.map((d) => DAYS_ES[d]);
  if (names.length === 1) return names[0];
  const last = names.pop()!;
  return `${names.join(", ")} y ${last}`;
}

export class SeguimientoService {
  static async list(clinicId: string): Promise<SeguimientoItem[]> {
    const plans = await prisma.treatmentPlan.findMany({
      where: { clinicId, status: { not: "CANCELLED" } },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true } },
        treatments: {
          select: { treatment: { select: { id: true, name: true } } },
          orderBy: { position: "asc" },
        },
        appointments: {
          select: {
            id: true,
            startAt: true,
            status: true,
            paymentStatus: true,
          },
          orderBy: { startAt: "asc" },
        },
      },
      orderBy: { startsAt: "desc" },
    });

    return plans.map((plan) => {
      const now = new Date();
      const completed = plan.appointments.filter((a) => a.status === "COMPLETED").length;
      const total = plan.appointments.length;

      let nextSessionAt: Date | null = null;
      for (const appt of plan.appointments) {
        if (
          (appt.status === "SCHEDULED" || appt.status === "CONFIRMED") &&
          appt.startAt > now &&
          (!nextSessionAt || appt.startAt < nextSessionAt)
        ) {
          nextSessionAt = appt.startAt;
        }
      }

      const hasPending = plan.appointments.some((a) => a.paymentStatus === "PENDING");
      const treatmentNames = plan.treatments.map((t) => t.treatment.name).join(" + ");
      const firstTreatmentId = plan.treatments[0]?.treatment.id ?? plan.id;

      return {
        id: plan.id,
        treatmentId: firstTreatmentId,
        treatmentName: treatmentNames || plan.name,
        patientId: plan.patient.id,
        patientName: `${plan.patient.firstName} ${plan.patient.lastName}`,
        performedAt: plan.startsAt.toISOString(),
        status: plan.status === "COMPLETED" ? ("completed" as const) : ("in_progress" as const),
        notes: plan.notes,
        payments: hasPending
          ? [{ id: plan.id, status: "PENDING", amount: 0, recordedAt: plan.createdAt.toISOString() }]
          : [],
        totalSessions: total > 0 ? total : null,
        completedSessions: total > 0 ? completed : null,
        frequencyDays: computeFrequencyDays(plan.appointments),
        nextAppointment: nextSessionAt ? nextSessionAt.toISOString() : null,
      };
    });
  }

  static async stats(clinicId: string): Promise<SeguimientoStats> {
    const items = await this.list(clinicId);
    const pendingPayments = items.filter((i) => i.payments.some((p) => p.status === "PENDING")).length;
    return {
      total: items.length,
      inProgress: items.filter((i) => i.status === "in_progress").length,
      completed: items.filter((i) => i.status === "completed").length,
      pendingPayments,
    };
  }
}

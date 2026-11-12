import type { PaymentMethod } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PagosService } from "@/server/caja/PagosService";
import { AuditService } from "@/server/audit/AuditService";
import { dayRange, pendingChargesToday, todayString } from "@/server/shell/ShellService";

/**
 * Caja del día (arquitectura.md, sección 5). Reutiliza PagosService para los movimientos
 * y agrega lo que faltaba: lista de cobros pendientes, totales por medio de pago y cierre guardado.
 * La sesión 4 mueve PagosService a src/server/caja (arquitectura.md, sección 9).
 */

export const PAYMENT_METHODS: PaymentMethod[] = ["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"];

const personName = (p: { firstName: string; lastName: string } | null | undefined, fallback = "") =>
  p ? `${p.firstName} ${p.lastName}`.trim() : fallback;

export class CajaService {
  /** Caja de un día. Sin fecha (o con una futura) es la de hoy; los días pasados son solo para mirar. */
  static async getDay(clinicId: string, now = new Date(), dateStr?: string | null) {
    const today = todayString(now);
    const businessDate = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && dateStr < today ? dateStr : today;
    const isToday = businessDate === today;
    const { start, end } = dayRange(businessDate);
    const [data, pending, closure] = await Promise.all([
      PagosService.getDailyCashSummary(clinicId, start, end),
      isToday ? pendingChargesToday(clinicId, now) : Promise.resolve([]),
      prisma.cashClosure.findUnique({
        where: { clinicId_businessDate: { clinicId, businessDate } },
        include: { closedBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);

    const paid = data.items.filter((i) => i.status === "PAID");
    const income = paid.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0);
    const expense = paid.filter((i) => i.amount < 0).reduce((s, i) => s + Math.abs(i.amount), 0);
    const byMethod: Record<string, number> = {};
    paid.forEach((i) => {
      const key = i.method ?? "UNKNOWN";
      byMethod[key] = (byMethod[key] ?? 0) + i.amount;
    });

    return {
      businessDate,
      isToday,
      totals: { income, expense, net: income - expense, paidCount: data.summary.paidCount },
      byMethod,
      movements: data.items.map((i) => ({ ...i, recordedAt: new Date(i.recordedAt).toISOString() })),
      pending: pending.map((p) => ({
        id: p.id,
        startAt: p.startAt.toISOString(),
        endAt: p.endAt.toISOString(),
        status: p.status,
        arrived: Boolean(p.arrivedAt),
        patientId: p.patient.id,
        patientName: personName(p.patient),
        doctorName: personName(p.doctor.profile, p.doctor.email),
        boxName: p.box.name,
      })),
      closure: closure
        ? {
            closedAt: closure.closedAt.toISOString(),
            closedByName: personName(closure.closedBy.profile, closure.closedBy.email),
            totalIncome: Number(closure.totalIncome),
            totalExpense: Number(closure.totalExpense),
            totalsByMethod: closure.totalsByMethod as Record<string, number>,
            pendingCount: closure.pendingCount,
            notes: closure.notes,
            // Cobros registrados después del cierre: la caja cambió y conviene volver a cerrar.
            changedSinceClosure: data.items.some((i) => new Date(i.recordedAt) > closure.closedAt),
          }
        : null,
    };
  }

  /** Cierra (o vuelve a cerrar) la caja del día con los totales de este momento. */
  static async close(input: { clinicId: string; userId: string; notes?: string | null }) {
    const day = await this.getDay(input.clinicId);
    const pendingAmount = 0; // el monto de lo pendiente no se conoce hasta elegir tratamiento
    const row = await prisma.cashClosure.upsert({
      where: { clinicId_businessDate: { clinicId: input.clinicId, businessDate: day.businessDate } },
      create: {
        clinicId: input.clinicId,
        businessDate: day.businessDate,
        closedById: input.userId,
        totalIncome: day.totals.income,
        totalExpense: day.totals.expense,
        totalsByMethod: day.byMethod,
        paidCount: day.totals.paidCount,
        pendingCount: day.pending.length,
        pendingAmount,
        notes: input.notes ?? null,
      },
      update: {
        closedById: input.userId,
        closedAt: new Date(),
        totalIncome: day.totals.income,
        totalExpense: day.totals.expense,
        totalsByMethod: day.byMethod,
        paidCount: day.totals.paidCount,
        pendingCount: day.pending.length,
        pendingAmount,
        notes: input.notes ?? null,
      },
    });
    await AuditService.log("cash.close", input.userId, `clinic=${input.clinicId} date=${day.businessDate} net=${day.totals.net}`);
    return row;
  }
}

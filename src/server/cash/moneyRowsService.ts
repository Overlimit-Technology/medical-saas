import { prisma } from "@/lib/prisma";
import { buildMoneyRows, type MoneyRows } from "@/lib/cash/moneyRows";

/** Inicio del primer turno de caja de la sede: desde ahí manda la caja por turno (1.2). `null` si nunca abrió uno. */
export async function firstShiftAt(clinicId: string): Promise<Date | null> {
  const first = await prisma.cashShift.findFirst({ where: { clinicId }, orderBy: { openedAt: "asc" }, select: { openedAt: true } });
  return first?.openedAt ?? null;
}

/**
 * Dinero de la sede entre `from` (incluido) y `to` (excluido), unificando la caja por turno con el histórico
 * de la caja antigua anterior al primer turno. Ver las definiciones en `src/lib/cash/moneyRows.ts`.
 */
export async function loadMoneyRows(clinicId: string, from: Date, to: Date, cutoff?: Date | null): Promise<MoneyRows> {
  const cut = cutoff === undefined ? await firstShiftAt(clinicId) : cutoff;
  const window = { gte: from, lt: to };
  // El histórico solo hace falta si el período empieza antes del primer turno.
  const legacyTo = cut && cut < to ? cut : to;
  const needLegacy = !cut || from < cut;
  const legacyWindow = { gte: from, lt: legacyTo };

  const [legacyPayments, legacyMovements, payments, refunds, entries, openSales] = await Promise.all([
    needLegacy
      ? prisma.paymentHistory.findMany({
          where: { recordedAt: legacyWindow, status: { in: ["PAID", "PENDING"] }, patientTreatment: { patient: { clinicId } } },
          select: { recordedAt: true, status: true, amount: true, patientTreatment: { select: { treatment: { select: { name: true } } } }, appointment: { select: { doctorId: true } } },
        })
      : Promise.resolve([]),
    needLegacy ? prisma.cashMovement.findMany({ where: { clinicId, recordedAt: legacyWindow }, select: { recordedAt: true, type: true, amount: true } }) : Promise.resolve([]),
    prisma.salePayment.findMany({
      where: { clinicId, createdAt: window, status: { not: "VOIDED" } },
      select: { createdAt: true, status: true, amount: true, sale: { select: { doctorId: true, items: { select: { description: true, total: true, doctorId: true } } } } },
    }),
    prisma.refund.findMany({ where: { clinicId, createdAt: window }, select: { createdAt: true, amount: true } }),
    prisma.cashEntry.findMany({ where: { clinicId, createdAt: window }, select: { createdAt: true, type: true, amount: true, voidedAt: true } }),
    prisma.sale.findMany({ where: { clinicId, createdAt: window, status: { in: ["OPEN", "PARTIAL"] } }, select: { createdAt: true, balance: true, status: true, doctorId: true } }),
  ]);

  return buildMoneyRows(
    {
      legacyPayments: legacyPayments.map((p) => ({
        recordedAt: p.recordedAt,
        status: p.status,
        amount: Number(p.amount),
        treatment: p.patientTreatment.treatment.name,
        doctorId: p.appointment?.doctorId ?? null,
      })),
      legacyMovements: legacyMovements.map((m) => ({ recordedAt: m.recordedAt, type: m.type, amount: Number(m.amount) })),
      payments: payments.map((p) => ({ createdAt: p.createdAt, status: p.status, amount: p.amount, items: p.sale.items, saleDoctorId: p.sale.doctorId })),
      refunds,
      entries: entries.map((e) => ({ createdAt: e.createdAt, type: e.type, amount: e.amount, voided: Boolean(e.voidedAt) })),
      openSales,
    },
    cut
  );
}

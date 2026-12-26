import { prisma } from "@/lib/prisma";
import { buildMoneyRows, type MoneyRows, type OtherIncome } from "@/lib/cash/moneyRows";
import { addDaysToDateString, chileDateString, chileStartOfDay } from "@/lib/chileTime";

/** Inicio del primer turno de caja de la sede: desde ahí manda la caja por turno (1.2). `null` si nunca abrió uno. */
export async function firstShiftAt(clinicId: string): Promise<Date | null> {
  const first = await prisma.cashShift.findFirst({ where: { clinicId }, orderBy: { openedAt: "asc" }, select: { openedAt: true } });
  return first?.openedAt ?? null;
}

const MAX_ROWS = 20_000;

/** Lo que entró sin pasar por la caja: convenios que pagaron y pagos en línea que no se pudieron aplicar (F-033, neto de lo devuelto). */
export async function loadOtherIncome(clinicId: string, from: Date, to: Date): Promise<OtherIncome[]> {
  const window = { gte: from, lt: to };
  const [agreements, online] = await Promise.all([
    prisma.agreementReceivable.findMany({
      where: { clinicId, status: "PAID", paidAt: window },
      select: { id: true, amount: true, paidAmount: true, paidAt: true, agreementId: true, saleId: true, patientId: true, agreement: { select: { name: true } } },
    }),
    prisma.payment.findMany({
      where: { clinicId, salePaymentId: "unapplied", status: { in: ["APPROVED", "PARTIALLY_REFUNDED"] }, approvedAt: window },
      select: { id: true, amount: true, refundedAmount: true, approvedAt: true, saleId: true, patientId: true },
    }),
  ]);
  const base = { treatment: null, doctorId: null };
  return [
    ...agreements.map((a) => ({ ...base, id: a.id, kind: "agreement" as const, at: a.paidAt!, amount: a.paidAmount ?? a.amount, method: null, label: a.agreement.name, agreementId: a.agreementId, saleId: a.saleId, patientId: a.patientId })),
    ...online
      .filter((p) => p.amount > p.refundedAmount)
      .map((p) => ({ ...base, id: p.id, kind: "online" as const, at: p.approvedAt!, amount: p.amount - p.refundedAmount, method: "ONLINE", label: "Pago en línea por revisar", agreementId: null, saleId: p.saleId, patientId: p.patientId })),
  ];
}

/** Lo que deben los pacientes hoy: cobros con saldo y, de la caja antigua, los que quedaron «Pendiente». No depende del período. */
export async function loadDebts(clinicId: string, doctorId?: string | null) {
  const cut = await firstShiftAt(clinicId);
  const [sales, legacy] = await Promise.all([
    prisma.sale.findMany({ where: { clinicId, status: { in: ["OPEN", "PARTIAL"] }, balance: { gt: 0 }, ...(doctorId ? { doctorId } : {}) }, select: { id: true, createdAt: true, balance: true }, take: MAX_ROWS }),
    prisma.paymentHistory.findMany({
      where: { status: "PENDING", amount: { gt: 0 }, patientTreatment: { patient: { clinicId } }, ...(cut ? { recordedAt: { lt: cut } } : {}), ...(doctorId ? { appointment: { doctorId } } : {}) },
      select: { id: true, recordedAt: true, amount: true },
      take: MAX_ROWS,
    }),
  ]);
  return [...sales.map((s) => ({ id: s.id, at: s.createdAt, amount: s.balance })), ...legacy.map((p) => ({ id: p.id, at: p.recordedAt, amount: Math.round(Number(p.amount)) }))];
}

/** Gastos de la sede: lo que salió de la caja y lo pagado por fuera. Un gasto pagado desde la caja se cuenta una vez. */
export async function loadExpenses(clinicId: string, from: string, to: string, cutoff?: Date | null) {
  const cut = cutoff === undefined ? await firstShiftAt(clinicId) : cutoff;
  const gte = chileStartOfDay(from);
  const lt = chileStartOfDay(addDaysToDateString(to, 1));
  const [entries, expenses, legacy] = await Promise.all([
    prisma.cashEntry.findMany({ where: { clinicId, type: "EXPENSE", voidedAt: null, createdAt: { gte, lt } }, select: { id: true, amount: true, description: true, createdAt: true, category: { select: { name: true } } }, take: MAX_ROWS }),
    prisma.expense.findMany({ where: { clinicId, status: "PAID", cashEntryId: null, paidDate: { gte: from, lte: to } }, select: { id: true, amount: true, description: true, paidDate: true, category: { select: { name: true } }, supplier: { select: { name: true } } }, take: MAX_ROWS }),
    !cut || gte < cut
      ? prisma.cashMovement.findMany({ where: { clinicId, type: "EXPENSE", recordedAt: { gte, lt: cut && cut < lt ? cut : lt } }, select: { id: true, amount: true, description: true, recordedAt: true }, take: MAX_ROWS })
      : [],
  ]);
  return [
    ...entries.map((e) => ({ id: e.id, date: chileDateString(e.createdAt), amount: e.amount, category: e.category?.name ?? "Sin categoría", concept: e.description, supplier: "" })),
    ...expenses.map((e) => ({ id: e.id, date: e.paidDate!, amount: e.amount, category: e.category?.name ?? "Sin categoría", concept: e.description, supplier: e.supplier?.name ?? "" })),
    ...legacy.map((e) => ({ id: e.id, date: chileDateString(e.recordedAt), amount: Math.round(Number(e.amount)), category: "Sin categoría", concept: e.description, supplier: "" })),
  ];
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

  const [legacyPayments, legacyMovements, payments, refunds, entries, openSales, other] = await Promise.all([
    needLegacy
      ? prisma.paymentHistory.findMany({
          where: { recordedAt: legacyWindow, status: { in: ["PAID", "PENDING"] }, patientTreatment: { patient: { clinicId } } },
          select: { recordedAt: true, status: true, amount: true, method: true, patientTreatment: { select: { treatment: { select: { name: true } } } }, appointment: { select: { doctorId: true } } },
        })
      : Promise.resolve([]),
    needLegacy ? prisma.cashMovement.findMany({ where: { clinicId, recordedAt: legacyWindow }, select: { recordedAt: true, type: true, amount: true, method: true } }) : Promise.resolve([]),
    prisma.salePayment.findMany({
      where: { clinicId, createdAt: window, status: { not: "VOIDED" } },
      select: { createdAt: true, status: true, amount: true, method: true, sale: { select: { doctorId: true, items: { select: { description: true, total: true, doctorId: true } } } } },
    }),
    prisma.refund.findMany({ where: { clinicId, createdAt: window }, select: { createdAt: true, amount: true, method: true } }),
    prisma.cashEntry.findMany({ where: { clinicId, createdAt: window }, select: { createdAt: true, type: true, amount: true, method: true, voidedAt: true } }),
    prisma.sale.findMany({ where: { clinicId, createdAt: window, status: { in: ["OPEN", "PARTIAL"] } }, select: { createdAt: true, balance: true, status: true, doctorId: true } }),
    loadOtherIncome(clinicId, from, to),
  ]);

  return buildMoneyRows(
    {
      legacyPayments: legacyPayments.map((p) => ({
        recordedAt: p.recordedAt,
        status: p.status,
        amount: Number(p.amount),
        treatment: p.patientTreatment.treatment.name,
        doctorId: p.appointment?.doctorId ?? null,
        method: p.method,
      })),
      legacyMovements: legacyMovements.map((m) => ({ recordedAt: m.recordedAt, type: m.type, amount: Number(m.amount), method: m.method })),
      payments: payments.map((p) => ({ createdAt: p.createdAt, status: p.status, amount: p.amount, method: p.method, items: p.sale.items, saleDoctorId: p.sale.doctorId })),
      refunds,
      entries: entries.map((e) => ({ createdAt: e.createdAt, type: e.type, amount: e.amount, method: e.method, voided: Boolean(e.voidedAt) })),
      openSales,
      other,
    },
    cut
  );
}

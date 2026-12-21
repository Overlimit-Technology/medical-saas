/**
 * OP04 · Flujo de caja: junta lo que entró (cobros de la caja, ingresos sueltos del turno y pagos de convenios) y lo
 * que salió (devoluciones y gastos pagados) por día o mes, y proyecta los próximos 30 días con las citas agendadas, lo
 * por cobrar a convenios y lo por pagar. Solo lectura. Administración y quien ve Reportes; todo filtra por sede.
 */
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileStartOfDay } from "@/lib/chileTime";
import { attendanceRate, buildFlow, projectFlow, PROJECTION_DAYS, type Granularity, type Movement } from "@/lib/cashflow/flow";
import { METHOD_LABEL, type Method } from "@/server/cash/CashService";

export type FlowSession = { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };

export class CashFlowError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "CashFlowError";
  }
}

export function canSeeCashFlow(s: FlowSession) {
  return s.role === "ADMIN" || s.isSuperAdmin === true || s.permissions.includes("REPORTES");
}
function requireView(s: FlowSession) {
  if (!canSeeCashFlow(s)) throw new CashFlowError("Acceso denegado.", 403);
}

/** Período máximo que se mira de una vez. */
export const MAX_FLOW_DAYS = 400;
/** Días de historia para la tasa de asistencia y el ticket promedio. */
const HISTORY_DAYS = 90;

const methodLabel = (m: string) => METHOD_LABEL[m as Method] ?? m;

/** Movimientos del período, en días de Chile. */
export async function flowMovements(clinicId: string, from: string, to: string): Promise<Movement[]> {
  const gte = chileStartOfDay(from);
  const lt = chileStartOfDay(addDaysToDateString(to, 1));
  const [payments, refunds, incomes, agreements, expenses, unapplied] = await Promise.all([
    // Igual que el arqueo: lo cobrado menos lo anulado; las devoluciones salen aparte.
    prisma.salePayment.findMany({
      where: { clinicId, status: { not: "VOIDED" }, createdAt: { gte, lt } },
      select: { amount: true, method: true, createdAt: true },
    }),
    prisma.refund.findMany({ where: { clinicId, createdAt: { gte, lt } }, select: { amount: true, method: true, createdAt: true } }),
    prisma.cashEntry.findMany({ where: { clinicId, type: "INCOME", createdAt: { gte, lt } }, select: { amount: true, method: true, createdAt: true } }),
    prisma.agreementReceivable.findMany({
      where: { clinicId, status: "PAID", paidAt: { gte, lt } },
      select: { amount: true, paidAmount: true, paidAt: true, agreement: { select: { name: true } } },
    }),
    prisma.expense.findMany({
      where: { clinicId, status: "PAID", paidDate: { gte: from, lte: to } },
      select: { amount: true, paidDate: true, category: { select: { name: true } } },
    }),
    // F-033 · Pagos en línea aprobados que no se pudieron aplicar a una venta (salePaymentId «unapplied»): el dinero
    // entró, pero no está en la caja. Neto de lo ya devuelto, en el día en que se aprobó.
    prisma.payment.findMany({
      where: { clinicId, salePaymentId: "unapplied", status: { in: ["APPROVED", "PARTIALLY_REFUNDED"] }, approvedAt: { gte, lt } },
      select: { amount: true, refundedAmount: true, approvedAt: true, provider: true },
    }),
  ]);
  const out: Movement[] = [];
  for (const p of payments) out.push({ date: chileDateString(p.createdAt), amount: p.amount, source: "caja", category: methodLabel(p.method) });
  for (const r of refunds) out.push({ date: chileDateString(r.createdAt), amount: r.amount, source: "devolucion", category: "Devoluciones" });
  for (const i of incomes) out.push({ date: chileDateString(i.createdAt), amount: i.amount, source: "ingreso", category: methodLabel(i.method) });
  for (const a of agreements) out.push({ date: chileDateString(a.paidAt!), amount: a.paidAmount ?? a.amount, source: "convenio", category: a.agreement.name });
  for (const u of unapplied) {
    const net = u.amount - u.refundedAmount;
    if (net > 0 && u.approvedAt) out.push({ date: chileDateString(u.approvedAt), amount: net, source: "en_linea", category: "Pago en línea" });
  }
  for (const e of expenses) out.push({ date: e.paidDate!, amount: e.amount, source: "gasto", category: e.category?.name ?? null });
  return out;
}

export async function getCashFlow(s: FlowSession, input: { from: string; to: string; granularity: Granularity }) {
  requireView(s);
  if (input.from > input.to) throw new CashFlowError("La fecha inicial no puede ser posterior a la final.");
  const span = Math.round((Date.parse(`${input.to}T12:00:00Z`) - Date.parse(`${input.from}T12:00:00Z`)) / 86_400_000);
  if (span > MAX_FLOW_DAYS) throw new CashFlowError(`Elige un período de hasta ${MAX_FLOW_DAYS} días.`);
  const movements = await flowMovements(s.clinicId, input.from, input.to);
  const flow = buildFlow(movements, input.from, input.to, input.granularity);
  return { ...flow, hasData: movements.length > 0 };
}

/** Proyección de los próximos 30 días (desde hoy). */
export async function getProjection(s: FlowSession, now = new Date()) {
  requireView(s);
  return projectionFor(s.clinicId, now);
}

/** Proyección de 30 días de una sede, sin revisar permisos (lo hace quien llama: el flujo de caja o el panel). */
export async function projectionFor(clinicId: string, now = new Date()) {
  const s = { clinicId };
  const today = chileDateString(now);
  const end = chileStartOfDay(addDaysToDateString(today, PROJECTION_DAYS));
  const historyFrom = chileStartOfDay(addDaysToDateString(today, -HISTORY_DAYS));
  const todayStart = chileStartOfDay(today);
  const [appointments, history, ticket, legacyTicket, receivables, payables] = await Promise.all([
    prisma.appointment.findMany({
      where: { clinicId: s.clinicId, status: { in: ["SCHEDULED", "CONFIRMED"] }, paymentStatus: "PENDING", startAt: { gte: todayStart, lt: end } },
      select: { startAt: true, paymentHistory: { select: { amount: true } } },
      take: 5000,
    }),
    prisma.appointment.groupBy({
      by: ["status"],
      where: { clinicId: s.clinicId, startAt: { gte: historyFrom, lt: todayStart }, status: { in: ["COMPLETED", "NO_SHOW", "CANCELLED"] } },
      _count: { _all: true },
    }),
    prisma.sale.aggregate({
      where: { clinicId: s.clinicId, kind: "APPOINTMENT", status: { not: "VOIDED" }, createdAt: { gte: historyFrom } },
      _avg: { total: true },
    }),
    // Sedes que no cobran citas en la caja: el promedio de lo registrado como pago de sus citas.
    prisma.paymentHistory.aggregate({
      where: { appointment: { clinicId: s.clinicId, startAt: { gte: historyFrom } }, amount: { gt: 0 } },
      _avg: { amount: true },
    }),
    prisma.agreementReceivable.findMany({ where: { clinicId: s.clinicId, status: { in: ["PENDING", "INVOICED"] } }, select: { amount: true, dueDate: true } }),
    prisma.expense.findMany({ where: { clinicId: s.clinicId, status: "PENDING" }, select: { amount: true, dueDate: true } }),
  ]);
  const count = (st: string) => history.find((h) => h.status === st)?._count._all ?? 0;
  const attendance = attendanceRate({ completed: count("COMPLETED"), noShow: count("NO_SHOW"), cancelled: count("CANCELLED") });
  const avg = ticket._avg.total ?? (legacyTicket._avg.amount != null ? Number(legacyTicket._avg.amount) : null);
  return projectFlow({
    today,
    appointments: appointments.map((a) => {
      const amount = a.paymentHistory ? Math.round(Number(a.paymentHistory.amount)) : null;
      return { date: chileDateString(a.startAt), amount: amount && amount > 0 ? amount : null };
    }),
    fallbackPrice: avg ? Math.round(avg) : null,
    attendance,
    receivables,
    payables,
  });
}

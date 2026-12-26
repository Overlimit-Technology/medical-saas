import { prisma } from "@/lib/prisma";
import { PagosService } from "@/server/caja/PagosService";
import { METHOD_LABEL, type Method } from "@/server/cash/CashService";
import { firstShiftAt } from "@/server/cash/moneyRowsService";
import { dayRange, todayString } from "@/server/shell/ShellService";

/**
 * Historial de caja, día por día. Desde el primer turno de la clínica se lee la caja de verdad (cobros, devoluciones,
 * ingresos y gastos); antes, la caja diaria antigua. Lo que «entró» se cuenta igual que en Inicio y en Reportes: lo
 * cobrado menos las devoluciones, más los otros ingresos. Sacar dinero para el banco se muestra, pero no es un gasto.
 */

export type DayMovement = {
  id: string;
  kind: "charge" | "refund" | "income" | "expense" | "withdrawal";
  at: string;
  /** Con signo: lo que sale va en negativo. */
  amount: number;
  title: string;
  detail: string;
  method: string;
  by: string | null;
};

const fullName = (p: { firstName: string; lastName: string } | null | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : "");
const methodLabel = (m: string | null) => (m ? METHOD_LABEL[m as Method] ?? m : "Sin medio registrado");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function legacyMovements(clinicId: string, from: Date, to: Date): Promise<DayMovement[]> {
  const { items } = await PagosService.getDailyCashSummary(clinicId, from, to);
  return items
    .filter((i) => i.status === "PAID")
    .map((i) => ({
      id: i.id,
      kind: i.movementType === "PAYMENT" ? "charge" : i.movementType === "INCOME" ? "income" : "expense",
      at: new Date(i.recordedAt).toISOString(),
      amount: i.amount,
      title: i.movementType === "PAYMENT" ? i.patientName : i.notes || (i.movementType === "INCOME" ? "Ingreso" : "Gasto"),
      detail: i.movementType === "PAYMENT" ? i.treatmentName : "",
      method: methodLabel(i.method),
      by: i.userName,
    }));
}

async function shiftMovements(clinicId: string, from: Date, to: Date): Promise<DayMovement[]> {
  const window = { gte: from, lt: to };
  const SALE = { select: { number: true, patientId: true, items: { select: { description: true } } } } as const;
  const [payments, refunds, entries] = await Promise.all([
    prisma.salePayment.findMany({ where: { clinicId, createdAt: window, status: { not: "VOIDED" } }, select: { id: true, amount: true, method: true, createdAt: true, createdById: true, sale: SALE } }),
    prisma.refund.findMany({ where: { clinicId, createdAt: window }, select: { id: true, amount: true, method: true, reason: true, createdAt: true, createdById: true, sale: SALE } }),
    prisma.cashEntry.findMany({ where: { clinicId, createdAt: window, voidedAt: null }, select: { id: true, type: true, amount: true, method: true, description: true, createdAt: true, createdById: true, category: { select: { name: true } } } }),
  ]);
  const unique = (ids: Array<string | null>) => Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const [people, users] = await Promise.all([
    prisma.patient.findMany({ where: { clinicId, id: { in: unique([...payments, ...refunds].map((p) => p.sale.patientId)) } }, select: { id: true, firstName: true, lastName: true } }),
    prisma.user.findMany({ where: { id: { in: unique([...payments, ...refunds, ...entries].map((p) => p.createdById)) } }, select: { id: true, profile: { select: { firstName: true, lastName: true } } } }),
  ]);
  const patient = new Map(people.map((p) => [p.id, fullName(p)]));
  const user = new Map(users.map((u) => [u.id, fullName(u.profile)]));
  const base = (r: { id: string; createdAt: Date; method: string; createdById: string }) => ({ id: r.id, at: r.createdAt.toISOString(), method: methodLabel(r.method), by: user.get(r.createdById) || null });
  const who = (sale: { number: number; patientId: string | null }) => (sale.patientId && patient.get(sale.patientId)) || `Cobro ${sale.number}`;
  return [
    ...payments.map((p) => ({ ...base(p), kind: "charge" as const, amount: p.amount, title: who(p.sale), detail: p.sale.items.map((i) => i.description).join(", ") })),
    ...refunds.map((r) => ({ ...base(r), kind: "refund" as const, amount: -r.amount, title: who(r.sale), detail: r.reason })),
    ...entries.map((e) => ({
      ...base(e),
      kind: e.type === "INCOME" ? ("income" as const) : e.type === "WITHDRAWAL" ? ("withdrawal" as const) : ("expense" as const),
      amount: e.type === "INCOME" ? e.amount : -e.amount,
      title: e.description,
      detail: e.category?.name ?? "",
    })),
  ];
}

export class CajaService {
  /** La caja de un día. Sin fecha (o con una futura) es la de hoy. */
  static async getDay(clinicId: string, now = new Date(), dateStr?: string | null) {
    const today = todayString(now);
    const date = dateStr && DAY.test(dateStr) && dateStr < today ? dateStr : today;
    const { start, end } = dayRange(date);
    const cut = await firstShiftAt(clinicId);
    const change = !cut || cut >= end ? end : cut > start ? cut : start;
    const [before, after, shifts, oldClosure] = await Promise.all([
      change > start ? legacyMovements(clinicId, start, change) : [],
      change < end ? shiftMovements(clinicId, change, end) : [],
      prisma.cashShift.findMany({
        where: { clinicId, openedAt: { lt: end }, OR: [{ closedAt: null }, { closedAt: { gte: start } }] },
        select: { id: true, openedAt: true, closedAt: true, holderId: true, closedById: true, difference: true, closeComment: true, register: { select: { name: true } } },
        orderBy: { openedAt: "asc" },
      }),
      prisma.cashClosure.findUnique({
        where: { clinicId_businessDate: { clinicId, businessDate: date } },
        select: { closedAt: true, notes: true, closedBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);
    const movements = [...before, ...after].sort((a, b) => b.at.localeCompare(a.at));
    const names = new Map(
      (await prisma.user.findMany({ where: { id: { in: shifts.map((s) => s.closedById ?? s.holderId) } }, select: { id: true, profile: { select: { firstName: true, lastName: true } } } })).map((u) => [u.id, fullName(u.profile)]),
    );
    const sum = (kinds: DayMovement["kind"][]) => movements.filter((m) => kinds.includes(m.kind)).reduce((total, m) => total + m.amount, 0);
    const income = sum(["charge", "refund", "income"]);
    const expense = Math.abs(sum(["expense"]));
    const byMethod = new Map<string, number>();
    for (const m of movements) if (m.kind === "charge" || m.kind === "refund" || m.kind === "income") byMethod.set(m.method, (byMethod.get(m.method) ?? 0) + m.amount);
    return {
      date,
      isToday: date === today,
      totals: { income, expense, net: income - expense, charges: movements.filter((m) => m.kind === "charge").length },
      byMethod: Array.from(byMethod, ([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total),
      movements,
      closings: [
        ...shifts.map((s) => ({
          id: s.id,
          register: s.register.name,
          by: names.get(s.closedById ?? s.holderId) || "",
          openedAt: s.openedAt.toISOString(),
          closedAt: s.closedAt?.toISOString() ?? null,
          difference: s.closedAt ? s.difference ?? 0 : null,
          note: s.closeComment,
        })),
        ...(oldClosure ? [{ id: "antiguo", register: "Caja", by: fullName(oldClosure.closedBy.profile) || oldClosure.closedBy.email, openedAt: null, closedAt: oldClosure.closedAt.toISOString(), difference: null, note: oldClosure.notes }] : []),
      ],
    };
  }
}

export type CashDay = Awaited<ReturnType<typeof CajaService.getDay>>;

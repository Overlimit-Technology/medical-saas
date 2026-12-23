import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileStartOfDay, weekdayOf } from "@/lib/chileTime";
import { hasPermission } from "@/lib/permissions";
import { hasFeature } from "@/lib/plans/entitlements";
import {
  DIMENSIONS, applyFilters, barsOf, findings, historyStart, kpisOf, parseFilters, previousRange, seriesOf, shortDay, splitsExpenses,
  type Bar, type Dimension, type Facts, type PanelFilters, type Ref, type VisitFact,
} from "@/lib/reportes/panel";
import type { SessionContext } from "@/server/auth/requireSession";
import { canSeeReceivables } from "@/server/agreements/AgreementsService";
import { canSeeCashFlow } from "@/server/cashflow/CashFlowService";
import { canSeeExpenses } from "@/server/expenses/ExpensesService";
import { supplyStates } from "@/server/inventory/supplyStates";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { MaintenanceService } from "@/server/resources/MaintenanceService";
import { adminClinicIds } from "@/server/sucursales/SucursalesService";
import { loadFacts } from "./panelFacts";

/**
 * Rediseño fase 5 · Panel de Reportes. Una sola lectura alimenta cifras, gráficos, hallazgos, detalle y exportaciones.
 * Sedes: la actual; quien es de Administración ve además las otras donde tiene acceso (nunca una sede por la URL).
 */

type Clinic = { id: string; name: string; openingTime: string | null; closingTime: string | null };

const minutesOf = (v: string | null, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};

async function scope(session: SessionContext, get: (k: string) => string | null, now: Date) {
  const isAdmin = session.role === "ADMIN" || session.isSuperAdmin === true;
  const mine = isAdmin ? await adminClinicIds(session.userId) : [];
  const ids = [session.clinicId, ...mine.filter((id) => id !== session.clinicId)];
  const [rows, plan] = await Promise.all([
    prisma.clinic.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, openingTime: true, closingTime: true } }),
    getEntitlements(session.clinicId),
  ]);
  const clinics = ids.flatMap((id) => rows.filter((r) => r.id === id));
  const today = chileDateString(now);
  const start = historyStart(plan.planKey, plan.grandfathered, today);
  const filters = parseFilters(get, today, start);
  // Sin elegir sede se parte por la actual: sumar sedes es una decisión de quien mira.
  const asked = get("branch");
  if (asked === "all" && clinics.length > 1) delete filters.branch;
  else filters.branch = clinics.some((c) => c.id === asked) ? asked! : session.clinicId;
  return { clinics, selected: filters.branch ? clinics.filter((c) => c.id === filters.branch) : clinics, filters, start, today };
}

async function gather(clinics: Clinic[], range: { from: string; to: string }) {
  const parts = await Promise.all(clinics.map((c) => loadFacts(c, range.from, range.to)));
  const facts: Facts = {
    visits: parts.flatMap((p) => p.facts.visits),
    money: parts.flatMap((p) => p.facts.money),
    debts: parts.flatMap((p) => p.facts.debts),
    expenses: parts.flatMap((p) => p.facts.expenses),
  };
  return { facts, truncated: parts.some((p) => p.truncated) };
}

async function occupancyOf(clinics: Clinic[], visits: VisitFact[], f: PanelFilters) {
  if (splitsExpenses(f) || !clinics.length) return null;
  const boxes = await prisma.box.groupBy({ by: ["clinicId"], where: { clinicId: { in: clinics.map((c) => c.id) }, isActive: true }, _count: { _all: true } });
  let days = 0;
  for (let d = f.from; d <= f.to; d = addDaysToDateString(d, 1)) if (weekdayOf(d) !== 0 && (!f.weekday || String(weekdayOf(d)) === f.weekday)) days += 1;
  const capacity = clinics.reduce((a, c) => a + (boxes.find((b) => b.clinicId === c.id)?._count._all ?? 0) * Math.max(0, minutesOf(c.closingTime, 1200) - minutesOf(c.openingTime, 480)) * days, 0);
  const booked = visits.filter((v) => v.status !== "CANCELLED" && v.status !== "NO_SHOW").reduce((a, v) => a + v.minutes, 0);
  return capacity > 0 ? Math.min(100, Math.round((booked / capacity) * 100)) : null;
}

/** Insumos: lo comprado y lo usado en el período, y lo que hay hoy. Se cruza solo por sede y fechas. */
async function suppliesOf(clinics: Clinic[], f: PanelFilters, now: Date) {
  const allowed = (await Promise.all(clinics.map(async (c) => (hasFeature(await getEntitlements(c.id), "inventory") ? [c] : [])))).flat();
  if (!allowed.length) return null;
  const ids = allowed.map((c) => c.id);
  const window = { gte: chileStartOfDay(f.from), lt: chileStartOfDay(addDaysToDateString(f.to, 1)) };
  const [states, moves] = await Promise.all([
    Promise.all(ids.map((id) => supplyStates(id, now))).then((x) => x.flat()),
    prisma.inventoryMovement.findMany({ where: { clinicId: { in: ids }, kind: { in: ["IN", "OUT", "ADJUST"] }, createdAt: window }, select: { productId: true, kind: true, quantity: true, unitCost: true, treatmentId: true }, take: 20_000 }),
  ]);
  const byId = new Map(states.map((s) => [s.id, s]));
  const treatments = await prisma.treatment.findMany({ where: { id: { in: Array.from(new Set(moves.flatMap((m) => (m.treatmentId ? [m.treatmentId] : [])))) } }, select: { id: true, name: true } });
  const add = (map: Map<string, number>, k: string, n: number) => map.set(k, (map.get(k) ?? 0) + n);
  const used = new Map<string, number>();
  const byTreatment = new Map<string, number>();
  let bought = 0;
  for (const m of moves) {
    const p = byId.get(m.productId);
    if (m.kind === "IN") bought += m.quantity * (m.unitCost ?? 0);
    else if (p && m.quantity < 0) {
      const money = Math.abs(m.quantity) * (p.unitCost ?? 0);
      add(used, p.name, money);
      add(byTreatment, treatments.find((t) => t.id === m.treatmentId)?.name ?? "Uso general", money);
    }
  }
  const bars = (map: Map<string, number>): Bar[] => Array.from(map, ([label, value]) => ({ id: label, label, value, previous: 0 })).filter((b) => b.value > 0).sort((a, b) => b.value - a.value).slice(0, 10);
  return {
    stockValue: states.reduce((a, s) => a + s.total * (s.unitCost ?? 0), 0),
    withoutCost: states.filter((s) => s.total > 0 && !s.unitCost).length,
    bought,
    used: Array.from(used.values()).reduce((a, n) => a + n, 0),
    byProduct: bars(used),
    byTreatment: bars(byTreatment),
    low: states.filter((s) => (s.loaded && s.state.level !== "ok") || s.notice).map((s) => ({ id: s.id, name: s.name, left: s.total, unit: s.unit, text: s.state.text, level: s.state.level })),
  };
}

export const LIST_KINDS = ["income", "expense", "debt", "completed", "noShow", "cancelled", "visits", "patients", "newPatients"] as const;
export type ListKind = (typeof LIST_KINDS)[number];
export const LIST_LABEL: Record<ListKind, string> = {
  income: "Cobrado", expense: "Gastos", debt: "Por cobrar", completed: "Atenciones", noShow: "No vinieron", cancelled: "Canceladas", visits: "Citas", patients: "Pacientes atendidos", newPatients: "Pacientes nuevos",
};
export type ListRow = { id: string; date: string; time?: string; title: string; detail: string; amount: number | null; href: string | null };

const canName = (s: SessionContext) => hasPermission(s.role, s.permissions, "PATIENTS", s.isSuperAdmin) || s.role === "ADMIN";

/** La lista que compone una cifra. Es la misma información que se sumó, fila por fila. */
export function listOf(facts: Facts, kind: ListKind, opts: { names: boolean; activeClinicId: string }): ListRow[] {
  const who = (n: string) => (opts.names ? n || "Sin paciente" : "Paciente");
  const join = (...x: string[]) => x.filter(Boolean).join(" · ");
  const newest = (a: ListRow, b: ListRow) => `${b.date}${b.time ?? ""}`.localeCompare(`${a.date}${a.time ?? ""}`);
  if (kind === "income" || kind === "debt")
    return (kind === "income" ? facts.money : facts.debts).map((m) => ({ id: m.id, date: m.date, title: m.patient ? who(m.patient) : m.concept, detail: join(m.patient ? m.concept : "", m.doctor.id === "none" ? "" : m.doctor.label, "method" in m ? String(m.method) : ""), amount: m.amount, href: null })).sort(newest);
  if (kind === "expense") return facts.expenses.map((e) => ({ id: e.id, date: e.date, title: e.concept, detail: join(e.category, e.supplier), amount: e.amount, href: null })).sort(newest);
  let rows = facts.visits;
  if (kind === "completed" || kind === "patients" || kind === "newPatients") rows = rows.filter((v) => v.status === "COMPLETED");
  if (kind === "noShow") rows = rows.filter((v) => v.status === "NO_SHOW");
  if (kind === "cancelled") rows = rows.filter((v) => v.status === "CANCELLED");
  if (kind === "newPatients") rows = rows.filter((v) => v.firstVisit);
  // Una fila por persona, con su atención más reciente (vienen de la más nueva a la más antigua).
  if (kind === "patients" || kind === "newPatients") rows = Array.from(new Map([...rows].reverse().map((v) => [v.patientId, v])).values());
  return rows
    .map((v) => ({ id: v.id, date: v.date, time: v.time, title: who(v.patient), detail: join(v.doctor.label, v.treatments.map((t) => t.label).join(", "), v.channel.label), amount: null, href: v.branch.id === opts.activeClinicId ? `/agenda?cita=${v.id}` : null }))
    .sort(newest);
}

const one = () => 1;
const visitsWith = (f: Facts, ...s: string[]) => f.visits.filter((v) => s.includes(v.status));

export async function getPanel(session: SessionContext, get: (k: string) => string | null, now = new Date()) {
  const { clinics, selected, filters, start, today } = await scope(session, get, now);
  const previous = previousRange(filters);
  const [a, b, supplies, equipment] = await Promise.all([
    gather(selected, filters),
    gather(selected, previous),
    suppliesOf(selected, filters, now),
    Promise.all(selected.map((c) => MaintenanceService.schedule(c.id, today))).then((x) => x.flat()),
  ]);
  const cur = applyFilters(a.facts, filters);
  const prev = applyFilters(b.facts, filters);
  const occupancy = await occupancyOf(selected, cur.visits, filters);
  const prevOccupancy = await occupancyOf(selected, prev.visits, { ...filters, ...previous });

  // Las opciones de cada filtro salen de lo que hay en el período, respetando los otros filtros.
  const options = {} as Record<Dimension, Ref[]>;
  for (const d of DIMENSIONS) {
    if (d === "branch") {
      options.branch = clinics.map((c) => ({ id: c.id, label: c.name }));
      continue;
    }
    const f = applyFilters(a.facts, filters, d);
    const seen = new Map([...barsOf(f.visits, [], d, one, 200), ...barsOf(f.money, [], d, one, 200)].map((x) => [x.id, { id: x.id, label: x.label }]));
    options[d] = Array.from(seen.values());
    if (d !== "weekday") options[d].sort((x, y) => Number(x.id === "none") - Number(y.id === "none") || x.label.localeCompare(y.label, "es"));
  }

  const money = (d: Dimension) => barsOf(cur.money, prev.money, d, (m) => m.amount);
  const count = (d: Dimension, ...s: string[]) => barsOf(visitsWith(cur, ...s), visitsWith(prev, ...s), d, one);
  const byLabel = (rows: Array<{ label: string; amount: number }>, before: Array<{ label: string; amount: number }>): Bar[] => {
    const m = new Map<string, Bar>();
    for (const [list, key] of [[rows, "value"], [before, "previous"]] as const)
      for (const r of list) {
        const x = m.get(r.label) ?? { id: r.label, label: r.label, value: 0, previous: 0 };
        x[key] += r.amount;
        m.set(r.label, x);
      }
    return Array.from(m.values()).sort((x, y) => y.value - x.value).slice(0, 10);
  };
  const doctors = barsOf(cur.visits, prev.visits, "doctor", one, 50).map((d) => {
    const own = applyFilters(cur, { ...filters, doctor: d.id });
    const k = kpisOf(own, { ...filters, doctor: d.id });
    return { id: d.id, name: d.label, completed: k.completed, noShow: k.noShow, noShowRate: k.noShowRate, cancelled: k.cancelled, income: k.income, ticket: k.ticket };
  });
  const hours = new Map<number, number>();
  for (const v of cur.visits) if (v.status !== "CANCELLED") hours.set(v.hour, (hours.get(v.hour) ?? 0) + 1);

  return {
    filters, previous, today, start, truncated: a.truncated || b.truncated,
    kpis: { ...kpisOf(cur, filters), occupancy },
    prev: { ...kpisOf(prev, filters), occupancy: prevOccupancy },
    findings: findings({ cur, prev, filters, occupancy, lowSupplies: supplies?.low.map((s) => s.name) ?? [], overdueEquipment: equipment.filter((e) => e.state === "overdue").map((e) => e.name) }),
    options,
    series: {
      income: seriesOf(cur.money.map((m) => ({ date: m.date, value: m.amount })), filters),
      visits: seriesOf(visitsWith(cur, "COMPLETED").map((v) => ({ date: v.date, value: 1 })), filters),
      noShow: seriesOf(visitsWith(cur, "NO_SHOW").map((v) => ({ date: v.date, value: 1 })), filters),
      newPatients: seriesOf(cur.visits.filter((v) => v.firstVisit).map((v) => ({ date: v.date, value: 1 })), filters),
    },
    bars: {
      incomeByDoctor: money("doctor"), incomeByTreatment: money("treatment"), incomeByAgreement: money("agreement"), incomeByBranch: money("branch"),
      incomeByMethod: byLabel(cur.money.map((m) => ({ label: m.method || "Sin medio", amount: m.amount })), prev.money.map((m) => ({ label: m.method || "Sin medio", amount: m.amount }))),
      expenseByCategory: byLabel(cur.expenses.map((e) => ({ label: e.category, amount: e.amount })), prev.expenses.map((e) => ({ label: e.category, amount: e.amount }))),
      visitsByTreatment: count("treatment", "COMPLETED"), visitsByChannel: count("channel", "COMPLETED"), visitsByAgreement: count("agreement", "COMPLETED"),
      newByChannel: barsOf(cur.visits.filter((v) => v.firstVisit), prev.visits.filter((v) => v.firstVisit), "channel", one),
      noShowByWeekday: count("weekday", "NO_SHOW"), noShowByDoctor: count("doctor", "NO_SHOW"), visitsByWeekday: count("weekday", "COMPLETED", "NO_SHOW", "CONFIRMED", "SCHEDULED"),
      visitsByHour: Array.from(hours).sort((x, y) => x[0] - y[0]).map(([h, value]) => ({ id: String(h), label: `${String(h).padStart(2, "0")}:00`, value, previous: 0 })) as Bar[],
      visitsByBox: byLabel(cur.visits.filter((v) => v.status !== "CANCELLED").map((v) => ({ label: v.box, amount: 1 })), prev.visits.filter((v) => v.status !== "CANCELLED").map((v) => ({ label: v.box, amount: 1 }))),
    },
    doctors,
    supplies,
    can: { receivables: canSeeReceivables(session), expenses: canSeeExpenses(session), flow: canSeeCashFlow(session), admin: session.role === "ADMIN" || session.isSuperAdmin === true },
  };
}
export type PanelData = Awaited<ReturnType<typeof getPanel>>;

export async function getList(session: SessionContext, kind: ListKind, get: (k: string) => string | null, now = new Date()) {
  const { selected, filters } = await scope(session, get, now);
  const { facts } = await gather(selected, filters);
  const rows = listOf(applyFilters(facts, filters), kind, { names: canName(session), activeClinicId: session.clinicId });
  return { kind, label: LIST_LABEL[kind], rows, total: rows.length, amount: rows.some((r) => r.amount !== null) ? rows.reduce((a, r) => a + (r.amount ?? 0), 0) : null, filters };
}

/** Todo lo que necesita una exportación completa: el panel y sus listas. */
export async function getExport(session: SessionContext, get: (k: string) => string | null, now = new Date()) {
  const panel = await getPanel(session, get, now);
  const [income, visits, expense] = await Promise.all((["income", "visits", "expense"] as const).map((k) => getList(session, k, get, now)));
  return { panel, lists: { income: income.rows, visits: visits.rows, expense: expense.rows } };
}

/** Los filtros puestos, en palabras, para el encabezado de lo exportado. */
export function filterText(p: Pick<PanelData, "filters" | "options">) {
  const names = DIMENSIONS.flatMap((d) => (p.filters[d] ? [p.options[d].find((o) => o.id === p.filters[d])?.label ?? ""] : p.options.branch.length > 1 && d === "branch" ? ["Todas las sedes"] : []));
  return [`Del ${shortDay(p.filters.from)} ${p.filters.from.slice(0, 4)} al ${shortDay(p.filters.to)} ${p.filters.to.slice(0, 4)}`, ...names.filter(Boolean)].join(" · ");
}

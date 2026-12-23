/**
 * Rediseño fase 5 · Panel de Reportes: cruces, comparación y «Qué mirar hoy» (reglas puras, sin base).
 * Trabaja sobre hechos ya leídos (citas, dinero, gastos). Los filtros se aplican igual a cifras, gráficos y detalle,
 * así que lo que se ve siempre calza con la lista que lo compone.
 */
import { addDaysToDateString, weekdayOf } from "@/lib/chileTime";
import type { PlanKey } from "@/lib/plans/catalog";

export const NONE = "none";
export const DIMENSIONS = ["doctor", "treatment", "branch", "agreement", "channel", "weekday"] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export const DIMENSION_LABEL: Record<Dimension, string> = {
  doctor: "Profesional",
  treatment: "Tratamiento",
  branch: "Sede",
  agreement: "Convenio",
  channel: "Cómo llegó",
  weekday: "Día",
};
export type PanelFilters = { from: string; to: string } & Partial<Record<Dimension, string>>;

export const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const WEEKDAYS_PLURAL = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];

/** Un valor con su nombre visible. */
export type Ref = { id: string; label: string };
type Tags = { branch: Ref; doctor: Ref; treatments: Ref[]; agreement: Ref; channel: Ref; date: string };

export type VisitFact = Tags & {
  id: string;
  time: string;
  hour: number;
  minutes: number;
  status: "SCHEDULED" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  patientId: string;
  patient: string;
  box: string;
  firstVisit: boolean;
};
export type MoneyFact = Tags & { id: string; amount: number; patient: string; method: string; concept: string };
/** Los gastos no son de un profesional ni de un tratamiento: solo se cruzan por sede y fecha. */
export type ExpenseFact = { id: string; date: string; branch: Ref; amount: number; category: string; concept: string; supplier: string };
export type DebtFact = Tags & { id: string; amount: number; patient: string; concept: string };
export type Facts = { visits: VisitFact[]; money: MoneyFact[]; expenses: ExpenseFact[]; debts: DebtFact[] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_RANGE_DAYS = 400;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

/** Historia que incluye el plan. null = completa. */
export function historyStart(plan: PlanKey, grandfathered: boolean, today: string): string | null {
  if (grandfathered || plan === "total") return null;
  return addDaysToDateString(today, plan === "plus" ? -366 : -92);
}

/** Filtros desde la dirección. Fechas raras o fuera del plan se corrigen solas en vez de fallar. */
export function parseFilters(get: (k: string) => string | null, today: string, start: string | null): PanelFilters {
  const day = (v: string | null) => (v && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : null);
  let to = day(get("to")) ?? today;
  if (to > today) to = today;
  let from = day(get("from")) ?? addDaysToDateString(to, -29);
  if (from > to) from = to;
  if (daysBetween(from, to) > MAX_RANGE_DAYS) from = addDaysToDateString(to, -(MAX_RANGE_DAYS - 1));
  if (start && from < start) from = start;
  if (to < from) to = from;
  const out: PanelFilters = { from, to };
  for (const d of DIMENSIONS) {
    const v = get(d)?.trim();
    if (v && v.length <= 160) out[d] = v;
  }
  return out;
}

export function previousRange(f: { from: string; to: string }) {
  const n = daysBetween(f.from, f.to);
  return { from: addDaysToDateString(f.from, -n), to: addDaysToDateString(f.from, -1) };
}

const inTags = (x: Tags, f: PanelFilters, skip?: Dimension) =>
  (skip === "doctor" || !f.doctor || x.doctor.id === f.doctor) &&
  (skip === "treatment" || !f.treatment || (x.treatments.length ? x.treatments.some((t) => t.id === f.treatment) : f.treatment === NONE)) &&
  (skip === "branch" || !f.branch || x.branch.id === f.branch) &&
  (skip === "agreement" || !f.agreement || x.agreement.id === f.agreement) &&
  (skip === "channel" || !f.channel || x.channel.id === f.channel) &&
  (skip === "weekday" || !f.weekday || String(weekdayOf(x.date)) === f.weekday);

/** ¿Hay un cruce que los gastos no tienen? Entonces gastos y resultado no se pueden calcular. */
export const splitsExpenses = (f: PanelFilters) => Boolean(f.doctor || f.treatment || f.agreement || f.channel);

export function applyFilters(facts: Facts, f: PanelFilters, skip?: Dimension): Facts {
  return {
    visits: facts.visits.filter((v) => inTags(v, f, skip)),
    money: facts.money.filter((m) => inTags(m, f, skip)),
    debts: facts.debts.filter((d) => inTags(d, f, skip)),
    expenses: splitsExpenses(f) ? [] : facts.expenses.filter((e) => (skip === "branch" || !f.branch || e.branch.id === f.branch) && (!f.weekday || String(weekdayOf(e.date)) === f.weekday)),
  };
}

const sum = (rows: Array<{ amount: number }>) => rows.reduce((a, r) => a + r.amount, 0);
const rate = (part: number, all: number) => (all > 0 ? Math.round((part / all) * 100) : null);

export type PanelKpis = {
  income: number;
  expense: number | null;
  net: number | null;
  debt: number;
  completed: number;
  noShow: number;
  cancelled: number;
  noShowRate: number | null;
  patients: number;
  newPatients: number;
  returning: number | null;
  ticket: number | null;
};

export function kpisOf(facts: Facts, f: PanelFilters): PanelKpis {
  const by = (s: VisitFact["status"]) => facts.visits.filter((v) => v.status === s);
  const done = by("COMPLETED");
  const noShow = by("NO_SHOW").length;
  const income = sum(facts.money);
  const expense = splitsExpenses(f) ? null : sum(facts.expenses);
  const people = new Set(done.map((v) => v.patientId));
  const fresh = new Set(done.filter((v) => v.firstVisit).map((v) => v.patientId));
  return {
    income,
    expense,
    net: expense === null ? null : income - expense,
    debt: sum(facts.debts),
    completed: done.length,
    noShow,
    cancelled: by("CANCELLED").length,
    noShowRate: rate(noShow, noShow + done.length),
    patients: people.size,
    newPatients: fresh.size,
    returning: rate(people.size - fresh.size, people.size),
    ticket: done.length ? Math.round(income / done.length) : null,
  };
}

export type Bar = { id: string; label: string; value: number; previous: number };

/** Barras por dimensión. `parts` reparte un monto entre varios tratamientos sin contarlo dos veces. */
function tally<T extends Tags>(rows: T[], dim: Dimension, value: (r: T) => number) {
  const out = new Map<string, { label: string; value: number }>();
  const add = (r: Ref, n: number) => {
    const cur = out.get(r.id) ?? { label: r.label, value: 0 };
    cur.value += n;
    out.set(r.id, cur);
  };
  for (const r of rows) {
    const v = value(r);
    if (dim === "treatment") {
      if (!r.treatments.length) add({ id: NONE, label: "Sin tratamiento" }, v);
      else for (const t of r.treatments) add(t, v / r.treatments.length);
    } else if (dim === "weekday") {
      const d = weekdayOf(r.date);
      add({ id: String(d), label: WEEKDAYS[d] }, v);
    } else add(r[dim], v);
  }
  return out;
}

export function barsOf<T extends Tags>(cur: T[], prev: T[], dim: Dimension, value: (r: T) => number, take = 10): Bar[] {
  const a = tally(cur, dim, value);
  const b = tally(prev, dim, value);
  const rows = Array.from(new Set([...Array.from(a.keys()), ...Array.from(b.keys())])).map((id) => ({
    id,
    label: a.get(id)?.label ?? b.get(id)!.label,
    value: Math.round(a.get(id)?.value ?? 0),
    previous: Math.round(b.get(id)?.value ?? 0),
  }));
  if (dim === "weekday") return rows.sort((x, y) => ((Number(x.id) + 6) % 7) - ((Number(y.id) + 6) % 7));
  return rows.filter((r) => r.value || r.previous).sort((x, y) => y.value - x.value || y.previous - x.previous).slice(0, take);
}

export type Step = "day" | "week" | "month";
export const stepFor = (f: { from: string; to: string }): Step => {
  const n = daysBetween(f.from, f.to);
  return n <= 31 ? "day" : n <= 120 ? "week" : "month";
};
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
export const shortDay = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** Serie en el tiempo con todos los tramos, también los que están en cero. */
export function seriesOf(rows: Array<{ date: string; value: number }>, f: { from: string; to: string }): Array<{ label: string; value: number; from: string; to: string }> {
  const step = stepFor(f);
  const out: Array<{ label: string; value: number; from: string; to: string }> = [];
  for (let d = f.from; d <= f.to; ) {
    let end = d;
    if (step === "week") end = addDaysToDateString(d, 6);
    if (step === "month") {
      const [y, m] = d.split("-").map(Number);
      end = `${d.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    }
    if (end > f.to) end = f.to;
    out.push({ label: step === "month" ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}` : shortDay(d), value: 0, from: d, to: end });
    d = addDaysToDateString(end, 1);
  }
  for (const r of rows) {
    const slot = out.find((s) => r.date >= s.from && r.date <= s.to);
    if (slot) slot.value += r.value;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Qué mirar hoy
// ---------------------------------------------------------------------------

export type Finding = {
  id: string;
  tone: "warn" | "good" | "info";
  title: string;
  /** Dónde se concentra el problema. */
  cause: string;
  action?: { label: string; href?: string; filter?: Partial<Record<Dimension, string>>; list?: string };
};
const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-CL")} ${n === 1 ? one : many}`;
/** Por debajo de esto, un cambio porcentual es ruido. */
export const MIN_VISITS = 10;

const ACTIVE_DIMS: Dimension[] = ["doctor", "treatment", "branch"];
/** Qué valor explica más de una caída: el que más perdió, si explica al menos la mitad. */
function biggestDrop(cur: MoneyFact[], prev: MoneyFact[], f: PanelFilters) {
  const total = sum(prev) - sum(cur);
  const all = ACTIVE_DIMS.filter((d) => !f[d]).flatMap((dim) => {
    const bars = barsOf(cur, prev, dim, (m) => m.amount, 100).filter((b) => b.id !== NONE);
    // Con un solo valor posible, decir que «casi todo es de ahí» no explica nada.
    return bars.length > 1 ? bars.map((b) => ({ dim, id: b.id, label: b.label, lost: b.previous - b.value })) : [];
  });
  const top = all.sort((a, b) => b.lost - a.lost)[0];
  return top && total > 0 && top.lost >= total / 2 ? top : null;
}

export function findings(input: {
  cur: Facts;
  prev: Facts;
  filters: PanelFilters;
  occupancy: number | null;
  lowSupplies: string[];
  overdueEquipment: string[];
}): Finding[] {
  const { cur, prev, filters } = input;
  const k = kpisOf(cur, filters);
  const p = kpisOf(prev, filters);
  const out: Finding[] = [];
  const enough = p.completed + p.noShow >= MIN_VISITS && k.completed + k.noShow >= MIN_VISITS;

  if (k.noShowRate !== null && k.noShow >= 3 && ((enough && p.noShowRate !== null && k.noShowRate - p.noShowRate >= 5) || (k.completed + k.noShow >= MIN_VISITS && k.noShowRate >= 15))) {
    const up = enough && p.noShowRate !== null && k.noShowRate > p.noShowRate;
    const missed = cur.visits.filter((v) => v.status === "NO_SHOW");
    const day = filters.weekday ? undefined : barsOf(missed, [], "weekday", () => 1).sort((a, b) => b.value - a.value)[0];
    const doctor = filters.doctor ? undefined : barsOf(missed, [], "doctor", () => 1)[0];
    const share = (n: number) => n / missed.length;
    const many = new Set(cur.visits.map((v) => v.doctor.id)).size > 1;
    const where =
      day && share(day.value) >= 0.4
        ? { text: `${share(day.value) >= 0.7 ? "Casi todas" : "La mayor parte"} los ${WEEKDAYS_PLURAL[Number(day.id)]} (${day.value} de ${missed.length}).`, filter: { weekday: day.id } }
        : doctor && many && share(doctor.value) >= 0.5
          ? { text: `${doctor.value} de ${missed.length} eran con ${doctor.label}.`, filter: { doctor: doctor.id } }
          : { text: `${plural(missed.length, "persona no llegó", "personas no llegaron")}, repartidas en distintos días.`, filter: undefined };
    out.push({
      id: "no_show",
      tone: "warn",
      title: up ? `Las inasistencias subieron de ${p.noShowRate} % a ${k.noShowRate} %` : `${k.noShowRate} % de las personas no llega a su hora`,
      cause: where.text,
      action: { label: "Revisar los recordatorios", href: "/configuracion/avisos", filter: where.filter, list: "noShow" },
    });
  }

  if (p.income > 0 && enough) {
    const change = Math.round(((k.income - p.income) / p.income) * 100);
    if (change <= -10) {
      const top = biggestDrop(cur.money, prev.money, filters);
      out.push({
        id: "income_down",
        tone: "warn",
        title: `Se cobró ${Math.abs(change)} % menos`,
        cause: top
          ? `${top.label}: ${clp(top.lost)} menos que antes.`
          : k.completed < p.completed
            ? `Hubo ${plural(p.completed - k.completed, "atención menos", "atenciones menos")}.`
            : "Se atendió parecido, pero se cobró menos por atención.",
        action: { label: "Ver los cobros", list: "income", filter: top ? { [top.dim]: top.id } : undefined },
      });
    } else if (change >= 10) out.push({ id: "income_up", tone: "good", title: `Se cobró ${change} % más`, cause: `${clp(k.income)} contra ${clp(p.income)} en el período anterior.` });
  }

  if (k.net !== null && k.net < 0) out.push({ id: "net", tone: "warn", title: "Salió más dinero del que entró", cause: `Gastos ${clp(k.expense ?? 0)}, cobrado ${clp(k.income)}.`, action: { label: "Ver los gastos", list: "expense" } });

  if (k.debt > 0 && k.debt >= Math.max(20_000, k.income * 0.1))
    out.push({ id: "debt", tone: "warn", title: `Falta cobrar ${clp(k.debt)}`, cause: `${plural(cur.debts.length, "cobro quedó", "cobros quedaron")} con saldo pendiente.`, action: { label: "Ver quién debe", list: "debt" } });

  if (enough && p.newPatients >= 5 && k.newPatients <= p.newPatients * 0.8)
    out.push({ id: "new_patients", tone: "warn", title: "Llegaron menos pacientes nuevos", cause: `${k.newPatients} contra ${p.newPatients} en el período anterior.`, action: { label: "Ver por dónde llegan", list: "newPatients" } });

  if (input.occupancy !== null && input.occupancy < 40 && k.completed >= MIN_VISITS)
    out.push({ id: "occupancy", tone: "info", title: `Los boxes se usan un ${input.occupancy} % del horario`, cause: "Hay horas libres para la lista de espera o una campaña.", action: { label: "Abrir la agenda", href: "/agenda" } });

  if (input.overdueEquipment.length)
    out.push({ id: "equipment", tone: "warn", title: plural(input.overdueEquipment.length, "equipo con la mantención vencida", "equipos con la mantención vencida"), cause: input.overdueEquipment.slice(0, 3).join(", "), action: { label: "Ver equipos", href: "/configuracion/recursos" } });
  if (input.lowSupplies.length)
    out.push({ id: "supplies", tone: "warn", title: plural(input.lowSupplies.length, "insumo se está acabando", "insumos se están acabando"), cause: input.lowSupplies.slice(0, 4).join(", "), action: { label: "Hacer el pedido", href: "/inventario?ver=pedido" } });

  const order = { warn: 0, good: 1, info: 2 } as const;
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 6);
}

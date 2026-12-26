/**
 * OP04 · Flujo de caja: totales por día o mes, tendencia y proyección a 30 días. Sin base de datos.
 * Fechas en días de Chile (AAAA-MM-DD). Montos en pesos enteros.
 */

export const FLOW_SOURCES = ["caja", "en_linea", "ingreso", "convenio", "devolucion", "gasto"] as const;
export type FlowSource = (typeof FLOW_SOURCES)[number];
export const FLOW_SOURCE_LABEL: Record<FlowSource, string> = {
  caja: "Cobros en caja",
  // F-033: los pagos en línea aplicados ya entran en «Cobros en caja» (medio «Pago en línea»); estos llegaron sobre una
  // cuenta ya pagada o anulada y quedan para revisar, pero el dinero sí entró.
  en_linea: "Pagos en línea por revisar",
  ingreso: "Otros ingresos de caja",
  convenio: "Pagos de convenios",
  devolucion: "Devoluciones",
  gasto: "Gastos pagados",
};
/** Solo los gastos salen. Una devolución es un cobro que se deshizo: se resta de lo que entró, igual que en Reportes. */
export const isOutflow = (source: FlowSource) => source === "gasto";
/** Con qué signo se muestra cada origen. */
export const signOf = (source: FlowSource) => (source === "gasto" || source === "devolucion" ? "−" : "+");

export type Movement = { date: string; amount: number; source: FlowSource; /** Gastos: categoría. Cobros: medio de pago. */ category?: string | null };
export type Granularity = "day" | "month";
export type FlowBucket = { key: string; income: number; outflow: number; net: number; cumulative: number };
export type Trend = { direction: "up" | "down" | "flat"; firstHalf: number; secondHalf: number; change: number | null };
export type FlowResult = {
  buckets: FlowBucket[];
  totals: { income: number; outflow: number; net: number };
  bySource: Array<{ source: FlowSource; total: number }>;
  incomeByMethod: Array<{ name: string; total: number }>;
  outflowByCategory: Array<{ name: string; total: number }>;
  trend: Trend;
};

const DAY_MS = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T12:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY_MS);
export const bucketKey = (date: string, g: Granularity) => (g === "month" ? date.slice(0, 7) : date);

/** Todas las llaves del período, también las vacías, para que el gráfico no salte días. */
export function bucketKeys(from: string, to: string, g: Granularity) {
  const keys: string[] = [];
  if (g === "day") {
    for (let d = from; d <= to && keys.length < 1000; d = addDays(d, 1)) keys.push(d);
    return keys;
  }
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > end) break;
    keys.push(k);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

const sortDesc = (map: Map<string, number>) => Array.from(map, ([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);

/** Tendencia: neto de la segunda mitad del período contra la primera (±5 % se considera estable). */
export function trendOf(buckets: Array<{ net: number }>): Trend {
  const half = Math.floor(buckets.length / 2);
  const firstHalf = buckets.slice(0, half).reduce((a, b) => a + b.net, 0);
  const secondHalf = buckets.slice(buckets.length - half).reduce((a, b) => a + b.net, 0);
  if (half === 0) return { direction: "flat", firstHalf: 0, secondHalf: 0, change: null };
  const change = firstHalf !== 0 ? Math.round(((secondHalf - firstHalf) / Math.abs(firstHalf)) * 100) : null;
  const diff = secondHalf - firstHalf;
  const threshold = Math.max(Math.abs(firstHalf), Math.abs(secondHalf)) * 0.05;
  const direction = Math.abs(diff) <= threshold ? "flat" : diff > 0 ? "up" : "down";
  return { direction, firstHalf, secondHalf, change };
}

/** Agrupa los movimientos del período. El saldo acumulado parte en cero al inicio del período. */
export function buildFlow(movements: Movement[], from: string, to: string, g: Granularity): FlowResult {
  const map = new Map(bucketKeys(from, to, g).map((k) => [k, { key: k, income: 0, outflow: 0, net: 0, cumulative: 0 }]));
  const bySource = new Map<FlowSource, number>();
  const byMethod = new Map<string, number>();
  const byCategory = new Map<string, number>();
  for (const m of movements) {
    if (m.date < from || m.date > to || !m.amount) continue;
    const b = map.get(bucketKey(m.date, g));
    if (!b) continue;
    const income = m.source === "devolucion" ? -m.amount : m.amount;
    if (isOutflow(m.source)) b.outflow += m.amount;
    else b.income += income;
    bySource.set(m.source, (bySource.get(m.source) ?? 0) + m.amount);
    const name = m.category?.trim() || (m.source === "devolucion" ? "Devoluciones" : isOutflow(m.source) ? "Sin categoría" : "Sin medio registrado");
    if (isOutflow(m.source)) byCategory.set(name, (byCategory.get(name) ?? 0) + m.amount);
    else {
      const key = m.source === "convenio" ? "Convenios" : name;
      byMethod.set(key, (byMethod.get(key) ?? 0) + income);
    }
  }
  let running = 0;
  const buckets = Array.from(map.values());
  for (const b of buckets) {
    b.net = b.income - b.outflow;
    running += b.net;
    b.cumulative = running;
  }
  const income = buckets.reduce((a, b) => a + b.income, 0);
  const outflow = buckets.reduce((a, b) => a + b.outflow, 0);
  return {
    buckets,
    totals: { income, outflow, net: income - outflow },
    bySource: FLOW_SOURCES.filter((s) => bySource.has(s)).map((source) => ({ source, total: bySource.get(source)! })),
    incomeByMethod: sortDesc(byMethod),
    outflowByCategory: sortDesc(byCategory),
    trend: trendOf(buckets),
  };
}

// ---------------------------------------------------------------------------
// Proyección
// ---------------------------------------------------------------------------

export const PROJECTION_DAYS = 30;
/** Citas pasadas (con resultado) necesarias para confiar en la tasa de asistencia. */
export const MIN_ATTENDANCE_SAMPLE = 20;

export type AttendanceCounts = { completed: number; noShow: number; cancelled: number };
export type Attendance = { rate: number; sample: number; enough: boolean; hasHistory: boolean };

/**
 * Tasa histórica de asistencia: atendidas / (atendidas + no llegó + canceladas). Sin historia se supone 100 %
 * (la pantalla lo avisa); con poca, se usa lo que hay y también se avisa.
 */
export function attendanceRate(c: AttendanceCounts): Attendance {
  const sample = c.completed + c.noShow + c.cancelled;
  if (sample === 0) return { rate: 1, sample: 0, enough: false, hasHistory: false };
  return { rate: c.completed / sample, sample, enough: sample >= MIN_ATTENDANCE_SAMPLE, hasHistory: true };
}

export type ProjectionInput = {
  today: string;
  days?: number;
  /** Citas agendadas por cobrar: fecha y precio (null si no tiene precio). */
  appointments: Array<{ date: string; amount: number | null }>;
  /** Precio de referencia para las citas sin precio (ticket promedio); null = no se proyectan. */
  fallbackPrice: number | null;
  attendance: Attendance;
  /** Por cobrar a convenios: lo pendiente y su vencimiento (null = sin fecha). */
  receivables: Array<{ dueDate: string | null; amount: number }>;
  /** Por pagar: lo pendiente y su vencimiento (null = sin fecha). */
  payables: Array<{ dueDate: string | null; amount: number }>;
  /** Saldo con el que se parte (el neto del período mirado, por ejemplo). */
  opening?: number;
};

export type ProjectionDay = { date: string; appointments: number; receivables: number; payables: number; net: number; cumulative: number };
export type Projection = {
  from: string;
  to: string;
  days: ProjectionDay[];
  totals: { appointments: number; receivables: number; payables: number; net: number; closing: number };
  counts: { appointments: number; withoutPrice: number; receivablesOutside: number; payablesOutside: number };
  attendance: Attendance;
  notices: string[];
};

/**
 * Proyección diaria: citas × precio × asistencia, más cuentas por cobrar y menos cuentas por pagar dentro del
 * horizonte. Lo vencido cae hoy (se espera ya); lo que no tiene fecha: lo por pagar cae hoy (se debe) y lo por
 * cobrar al final (no se sabe cuándo llega). Lo que vence después del horizonte no entra.
 */
export function projectFlow(input: ProjectionInput): Projection {
  const n = input.days ?? PROJECTION_DAYS;
  const from = input.today;
  const to = addDays(from, n - 1);
  const map = new Map<string, ProjectionDay>();
  for (let i = 0; i < n; i++) {
    const d = addDays(from, i);
    map.set(d, { date: d, appointments: 0, receivables: 0, payables: 0, net: 0, cumulative: 0 });
  }
  const at = (d: string) => map.get(d < from ? from : d);
  const counts = { appointments: 0, withoutPrice: 0, receivablesOutside: 0, payablesOutside: 0 };
  const rate = input.attendance.rate;

  for (const a of input.appointments) {
    if (a.date < from || a.date > to) continue;
    const price = a.amount ?? input.fallbackPrice;
    counts.appointments += 1;
    if (a.amount == null) counts.withoutPrice += 1;
    if (price == null || price <= 0) continue;
    at(a.date)!.appointments += price * rate;
  }
  for (const r of input.receivables) {
    if (r.amount <= 0) continue;
    if (r.dueDate && r.dueDate > to) {
      counts.receivablesOutside += 1;
      continue;
    }
    at(r.dueDate ?? to)!.receivables += r.amount;
  }
  for (const p of input.payables) {
    if (p.amount <= 0) continue;
    if (p.dueDate && p.dueDate > to) {
      counts.payablesOutside += 1;
      continue;
    }
    at(p.dueDate ?? from)!.payables += p.amount;
  }

  let running = input.opening ?? 0;
  const days = Array.from(map.values());
  for (const d of days) {
    d.appointments = Math.round(d.appointments);
    d.net = d.appointments + d.receivables - d.payables;
    running += d.net;
    d.cumulative = running;
  }
  const sum = (k: "appointments" | "receivables" | "payables") => days.reduce((a, d) => a + d[k], 0);
  const totals = { appointments: sum("appointments"), receivables: sum("receivables"), payables: sum("payables"), net: 0, closing: running };
  totals.net = totals.appointments + totals.receivables - totals.payables;

  const notices: string[] = [];
  if (!input.attendance.hasHistory)
    notices.push("La sede todavía no tiene citas pasadas con resultado: se supone que asisten todas, así que la proyección es optimista.");
  else if (!input.attendance.enough) notices.push(`Hay pocas citas pasadas (${input.attendance.sample}) para calcular la asistencia: tómalo como referencia.`);
  if (counts.withoutPrice)
    notices.push(
      input.fallbackPrice
        ? `${counts.withoutPrice} cita(s) sin precio se proyectan con el ticket promedio.`
        : `${counts.withoutPrice} cita(s) sin precio no se proyectan.`,
    );
  if (!counts.appointments && !totals.receivables && !totals.payables) notices.push("No hay citas, cobros ni pagos pendientes en los próximos 30 días.");
  return { from, to, days, totals, counts, attendance: input.attendance, notices };
}

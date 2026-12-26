/**
 * Calculo de las metricas del panel personalizable (ver src/lib/dashboard/catalog.ts).
 * Cada fuente de datos se consulta una sola vez por pedido y por periodo (actual o anterior), y las
 * metricas que comparten fuente reutilizan el resultado. Todo filtra por la sede de la sesion.
 */
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, formatChile, formatChileTime, weekdayOf } from "@/lib/chileTime";
import { METRIC_BY_ID, isTool, type BreakdownItem, type ListRow, type MetricResult, type SeriesPoint } from "@/lib/dashboard/catalog";
import { bucketIndex, type PeriodRange } from "@/lib/dashboard/period";
import { VacationsService } from "@/server/vacations/VacationsService";
import { firstShiftAt, loadDebts, loadMoneyRows } from "@/server/cash/moneyRowsService";
import { incomeOf, type MoneyRow } from "@/lib/cash/moneyRows";
import { GoogleReputationService } from "@/server/crm/google/GoogleReputationService";
import { reputationWidgetRows } from "@/lib/reputation/googleReviews";
import { adverseBreakdown, onlinePaymentBreakdown, automationBreakdown, consentBreakdown, examBreakdown, npsByDoctor, responseTimes, shiftRows, stockAlertRows, sumByName } from "@/lib/dashboard/moduleMetrics";
import { branchComparison, equipmentStatus, kineRoom, patientsWithoutNext, suppliesRunningOut, upcomingEvents } from "@/server/dashboard/operationMetrics";
import { projectionFor } from "@/server/cashflow/CashFlowService";
import { getChatDb } from "@/server/chat-meta/chatStore";
import { stageProbabilities, stageKindOf } from "@/presentation/interesados/leadInsights";
import { VISIT_LABEL } from "@/lib/agenda/visitState";

/** Filtros de un widget personalizado (la sede se resuelve antes: llega como clinicId). */
export type MetricFilters = { doctorId?: string | null; stageId?: string | null };

type Window = { from: Date; to: Date };
type Which = "cur" | "prev";

const HOUR = 3_600_000;
const num = (v: unknown) => Number(v ?? 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number, d: number) => (d ? round1((n / d) * 100) : 0);
const fullName = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}`.trim() : "");

const APPOINTMENT_STATUS: Record<string, { label: string; color: string; tone: "ok" | "warn" | "off" | "err" }> = {
  SCHEDULED: { label: VISIT_LABEL.SCHEDULED, color: "#e8a020", tone: "warn" },
  CONFIRMED: { label: VISIT_LABEL.CONFIRMED, color: "#50c9d5", tone: "ok" },
  COMPLETED: { label: VISIT_LABEL.COMPLETED, color: "#1e737b", tone: "ok" },
  CANCELLED: { label: VISIT_LABEL.CANCELLED, color: "#c3ced6", tone: "off" },
  NO_SHOW: { label: VISIT_LABEL.NO_SHOW, color: "#e5484d", tone: "err" },
};

const PAYMENT_STATUS: Record<string, { label: string; color: string }> = {
  PAID: { label: "Pagada", color: "#1d9aa6" },
  PENDING: { label: "Pendiente", color: "#e8a020" },
  WAIVED: { label: "Exenta", color: "#c3ced6" },
};

const PLAN_STATUS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: "Activo", color: "#1d9aa6" },
  COMPLETED: { label: "Completado", color: "#1e737b" },
  CANCELLED: { label: "Cancelado", color: "#c3ced6" },
};

const INVOICE_STATUS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Por emitir", color: "#e8a020" },
  ISSUED: { label: "Emitida", color: "#2a78d6" },
  PAID: { label: "Pagada", color: "#1d9aa6" },
  CANCELLED: { label: "Anulada", color: "#c3ced6" },
};

const ALERT_TYPE: Record<string, string> = {
  APPOINTMENT_CREATED: "Citas nuevas",
  APPOINTMENT_RESCHEDULED: "Reagendamientos",
  APPOINTMENT_CANCELLED: "Cancelaciones",
  APPOINTMENT_CONFLICT: "Choques de agenda",
  PATIENT_ARRIVED: "Llegadas",
  PAYMENT_PENDING: "Cobros pendientes",
  CUSTOM: "Otras",
};

const TEMPERATURE: Record<string, string> = { HOT: "Interés alto", WARM: "Interés medio", COLD: "Interés bajo" };
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const AGE_GROUPS = ["0 a 17", "18 a 29", "30 a 44", "45 a 59", "60 o más", "Sin dato"];
const MAX_ITEMS = 8;

/** Suma por tramo del periodo. */
function bucketSeries<T>(range: PeriodRange, items: T[], date: (x: T) => Date, value: (x: T) => number = () => 1): SeriesPoint[] {
  const values = range.buckets.map(() => 0);
  for (const item of items) {
    const i = bucketIndex(range.buckets, chileDateString(date(item)));
    if (i >= 0) values[i] += value(item);
  }
  return range.buckets.map((b, i) => ({ label: b.label, value: round1(values[i]) }));
}

/**
 * Los tramos del periodo anterior, corridos los mismos dias que separan ambos periodos: el tramo i
 * de la comparacion queda bajo el tramo i del actual (en años y semestres puede correrse un dia).
 */
function previousRange(range: PeriodRange): PeriodRange {
  const days = Math.round((Date.parse(range.start) - Date.parse(range.prevStart)) / 86_400_000);
  return {
    ...range,
    buckets: range.buckets.map((b) => ({ label: b.label, start: addDaysToDateString(b.start, -days), end: addDaysToDateString(b.end, -days) })),
  };
}

/** Porcentaje por tramo: num/den de los items de cada tramo. */
function rateSeries<T>(range: PeriodRange, items: T[], date: (x: T) => Date, isNum: (x: T) => boolean, isDen: (x: T) => boolean): SeriesPoint[] {
  const n = range.buckets.map(() => 0);
  const d = range.buckets.map(() => 0);
  for (const item of items) {
    const i = bucketIndex(range.buckets, chileDateString(date(item)));
    if (i < 0 || !isDen(item)) continue;
    d[i] += 1;
    if (isNum(item)) n[i] += 1;
  }
  return range.buckets.map((b, i) => ({ label: b.label, value: pct(n[i], d[i]) }));
}

/**
 * Reparto en categorias. Por defecto ordena de mayor a menor y junta lo que pase de 8 en "Otros".
 * Con `keepOrder` respeta el orden dado (estados, dias, tramos de edad) para que cada categoria
 * conserve su color aunque cambie el periodo.
 */
function breakdown(entries: Array<BreakdownItem>, opts: { keepOrder?: boolean; keepZeros?: boolean } = {}): MetricResult {
  let items = entries.filter((e) => opts.keepZeros || e.value > 0).map((e) => ({ ...e, value: round1(e.value) }));
  if (!opts.keepOrder) items.sort((a, b) => b.value - a.value);
  if (items.length > MAX_ITEMS) {
    const rest = items.slice(MAX_ITEMS - 1).reduce((acc, e) => acc + e.value, 0);
    items = [...items.slice(0, MAX_ITEMS - 1), { label: "Otros", value: round1(rest), color: "#a3b1bb" }];
  }
  return { shape: "breakdown", total: round1(items.reduce((acc, e) => acc + e.value, 0)), items };
}

function tally<T>(items: T[], key: (x: T) => string | null, value: (x: T) => number = () => 1) {
  const map = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    map.set(k, (map.get(k) ?? 0) + value(item));
  }
  return map;
}

function normalizeGender(raw: string | null) {
  const g = (raw ?? "").trim().toLowerCase();
  if (!g) return "Sin dato";
  if (g.startsWith("f") || g.startsWith("muj")) return "Femenino";
  if (g.startsWith("m") || g.startsWith("hom")) return "Masculino";
  return "Otro";
}

function ageGroup(birth: Date | null, today: string) {
  if (!birth) return "Sin dato";
  const [ty, tm, td] = today.split("-").map(Number);
  const [by, bm, bd] = chileDateString(birth).split("-").map(Number);
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  if (age < 18) return AGE_GROUPS[0];
  if (age < 30) return AGE_GROUPS[1];
  if (age < 45) return AGE_GROUPS[2];
  if (age < 60) return AGE_GROUPS[3];
  return AGE_GROUPS[4];
}

/** Meses YYYY-MM que se cruzan con el rango [start, end). */
function monthsIn(start: string, end: string) {
  const months: string[] = [];
  let [y, mo] = start.split("-").map(Number);
  for (;;) {
    const key = `${y}-${`${mo}`.padStart(2, "0")}`;
    if (`${key}-01` >= end) break;
    months.push(key);
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  return months;
}

export class DashboardMetrics {
  private cache = new Map<string, Promise<unknown>>();
  private readonly win: Record<Which, Window>;
  private readonly today: string;

  constructor(
    private readonly clinicId: string,
    private readonly range: PeriodRange,
    private readonly now: Date = new Date(),
    private readonly filters: MetricFilters = {},
    /** Quién mira: la comparación de sucursales solo incluye las suyas. */
    private readonly userId: string | null = null
  ) {
    this.win = {
      cur: { from: chileLocalToDate(range.start, "00:00"), to: chileLocalToDate(range.end, "00:00") },
      prev: { from: chileLocalToDate(range.prevStart, "00:00"), to: chileLocalToDate(range.prevEnd, "00:00") },
    };
    this.today = chileDateString(now);
  }

  private doctorWhere() {
    return this.filters.doctorId ? { doctorId: this.filters.doctorId } : {};
  }

  private stageWhere() {
    return this.filters.stageId ? { columnId: this.filters.stageId } : {};
  }

  /** Etapas abiertas (ni Ganado ni Perdido): lo que de verdad sigue en el embudo. */
  private openColumnIds() {
    return this.load("openColumns", async () => {
      const columns = await prisma.leadColumn.findMany({ where: { clinicId: this.clinicId }, select: { id: true, name: true } });
      return columns.filter((c) => stageKindOf(c) === "open").map((c) => c.id);
    });
  }

  /** Filtro de interesados en etapas abiertas (y en la etapa elegida, si hay filtro). */
  private async openLeadsWhere() {
    const open = await this.openColumnIds();
    const ids = this.filters.stageId ? open.filter((id) => id === this.filters.stageId) : open;
    return { columnId: { in: ids } };
  }

  private load<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (!this.cache.has(key)) this.cache.set(key, fn());
    return this.cache.get(key) as Promise<T>;
  }

  // -------------------------------------------------------------------------
  // Fuentes
  // -------------------------------------------------------------------------

  private appointments(w: Which) {
    return this.load(`appointments:${w}`, () =>
      prisma.appointment.findMany({
        where: { clinicId: this.clinicId, startAt: { gte: this.win[w].from, lt: this.win[w].to }, ...this.doctorWhere() },
        select: {
          startAt: true,
          endAt: true,
          status: true,
          paymentStatus: true,
          patientId: true,
          doctorId: true,
          boxId: true,
          arrivedAt: true,
          createdBy: true,
        },
      })
    );
  }

  /**
   * Dinero (1.2): caja por turno desde el primer turno de la sede y caja antigua antes de ese corte, sin
   * contar dos veces. Definiciones en src/lib/cash/moneyRows.ts. El filtro de profesional se aplica por fila.
   */
  private money(w: Which) {
    return this.load(`money:${w}`, async () => {
      const cutoff = await this.load("cashCutoff", () => firstShiftAt(this.clinicId));
      const rows = await loadMoneyRows(this.clinicId, this.win[w].from, this.win[w].to, cutoff);
      const doctorId = this.filters.doctorId;
      if (!doctorId) return rows;
      const only = (list: MoneyRow[]) => list.filter((r) => r.doctorId === doctorId);
      return { ...rows, collected: only(rows.collected), pending: only(rows.pending), manualIn: [], otherIn: [] };
    });
  }

  private collected(w: Which) {
    return this.money(w).then((m) => m.collected);
  }

  /** Todo lo que entró; con un profesional elegido, solo lo cobrado por sus atenciones. */
  private income(w: Which) {
    return this.money(w).then((m) => incomeOf(m));
  }

  /** Lo que deben los pacientes hoy, sin importar cuándo nació la deuda. La línea muestra cómo se fue juntando. */
  private async owedNow(): Promise<MetricResult> {
    const doctorId = this.filters.doctorId;
    const debts = await loadDebts(this.clinicId, doctorId);
    const from = this.win.cur.from;
    const before = debts.filter((d) => d.at < from).reduce((a, d) => a + d.amount, 0);
    let running = before;
    const series = bucketSeries(this.range, debts.filter((d) => d.at >= from), (d) => d.at, (d) => d.amount).map((point) => ({ ...point, value: (running += point.value) }));
    return { shape: "trend", value: debts.reduce((a, d) => a + d.amount, 0), previous: null, series };
  }

  private cashIn(w: Which) {
    return this.money(w).then((m) => m.cashIn);
  }

  private cashOut(w: Which) {
    return this.money(w).then((m) => m.cashOut);
  }

  /** Ingresos y egresos de caja juntos (egresos en negativo), para el saldo. */
  private cashNet(w: Which) {
    return this.money(w).then((m) => [...m.cashIn, ...m.cashOut.map((r) => ({ ...r, amount: -r.amount }))]);
  }

  private leads(w: Which) {
    return this.load(`leads:${w}`, () =>
      prisma.crmLead.findMany({
        where: { clinicId: this.clinicId, createdAt: { gte: this.win[w].from, lt: this.win[w].to }, ...this.stageWhere() },
        select: { createdAt: true, channel: true, converted: true },
      })
    );
  }

  private messages(w: Which) {
    return this.load(`messages:${w}`, () =>
      prisma.crmLeadMessage.findMany({
        where: { lead: { clinicId: this.clinicId }, createdAt: { gte: this.win[w].from, lt: this.win[w].to } },
        select: { createdAt: true, direction: true },
      })
    );
  }

  private performed(w: Which) {
    return this.load(`performed:${w}`, () =>
      prisma.patientTreatment.findMany({
        where: { patient: { clinicId: this.clinicId }, performedAt: { gte: this.win[w].from, lt: this.win[w].to } },
        select: { performedAt: true, treatment: { select: { name: true, fonasaCode: true } } },
      })
    );
  }

  private plans(w: Which) {
    return this.load(`plans:${w}`, () =>
      prisma.treatmentPlan.findMany({
        where: { clinicId: this.clinicId, createdAt: { gte: this.win[w].from, lt: this.win[w].to } },
        select: { createdAt: true, status: true },
      })
    );
  }

  private imaging(w: Which) {
    return this.load(`imaging:${w}`, () =>
      prisma.patientImaging.findMany({
        where: { clinicId: this.clinicId, removedAt: null, studiedAt: { gte: this.win[w].from, lt: this.win[w].to } },
        select: { studiedAt: true, status: true },
      })
    );
  }

  private invoices(w: Which) {
    const [start, end] = w === "cur" ? [this.range.start, this.range.end] : [this.range.prevStart, this.range.prevEnd];
    return this.load(`invoices:${w}`, () =>
      prisma.professionalInvoice.findMany({
        where: { clinicId: this.clinicId, month: { in: monthsIn(start, end) } },
        select: { month: true, status: true, netAmount: true },
      })
    );
  }

  /** Fechas de creacion de una tabla con clinicId y createdAt (o el campo de fecha que se indique). */
  private dates(model: "patient" | "clinicalVisit" | "clinicalRecord" | "observation" | "patientAccount", w: Which) {
    const where = { clinicId: this.clinicId };
    const window = { gte: this.win[w].from, lt: this.win[w].to };
    return this.load(`${model}:${w}`, async (): Promise<Date[]> => {
      switch (model) {
        case "patient":
          return (await prisma.patient.findMany({ where: { ...where, createdAt: window }, select: { createdAt: true } })).map((r) => r.createdAt);
        case "clinicalVisit":
          return (await prisma.clinicalVisit.findMany({ where: { ...where, startedAt: window }, select: { startedAt: true } })).map((r) => r.startedAt);
        case "clinicalRecord":
          return (await prisma.clinicalRecord.findMany({ where: { ...where, createdAt: window }, select: { createdAt: true } })).map((r) => r.createdAt);
        case "observation":
          return (await prisma.observation.findMany({ where: { ...where, effectiveAt: window }, select: { effectiveAt: true } })).map((r) => r.effectiveAt);
        case "patientAccount":
          return (await prisma.patientAccount.findMany({ where: { ...where, createdAt: window }, select: { createdAt: true } })).map((r) => r.createdAt);
      }
    });
  }

  private userNames(ids: string[]) {
    const unique = Array.from(new Set(ids)).sort();
    return this.load(`users:${unique.join(",")}`, async () => {
      const users = unique.length
        ? await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, profile: { select: { firstName: true, lastName: true } } } })
        : [];
      return new Map(users.map((u) => [u.id, fullName(u.profile) || "Profesional"]));
    });
  }

  // -------------------------------------------------------------------------
  // Formas comunes
  // -------------------------------------------------------------------------

  private async countTrend<T>(src: (w: Which) => Promise<T[]>, date: (x: T) => Date, keep: (x: T) => boolean = () => true, value: (x: T) => number = () => 1): Promise<MetricResult> {
    const [cur, prev] = await Promise.all([src.call(this, "cur"), src.call(this, "prev")]);
    const sum = (rows: T[]) => round1(rows.filter(keep).reduce((acc, x) => acc + value(x), 0));
    return {
      shape: "trend",
      value: sum(cur),
      previous: sum(prev),
      series: bucketSeries(this.range, cur.filter(keep), date, value),
      previousSeries: bucketSeries(previousRange(this.range), prev.filter(keep), date, value),
    };
  }

  private async rateTrend<T>(src: (w: Which) => Promise<T[]>, date: (x: T) => Date, isNum: (x: T) => boolean, isDen: (x: T) => boolean): Promise<MetricResult> {
    const [cur, prev] = await Promise.all([src.call(this, "cur"), src.call(this, "prev")]);
    const rate = (rows: T[]) => {
      const den = rows.filter(isDen);
      return den.length ? pct(den.filter(isNum).length, den.length) : 0;
    };
    const prevDen = prev.filter(isDen).length;
    return {
      shape: "trend",
      value: rate(cur),
      previous: prevDen ? rate(prev) : null,
      series: rateSeries(this.range, cur, date, isNum, isDen),
      previousSeries: prevDen ? rateSeries(previousRange(this.range), prev, date, isNum, isDen) : undefined,
    };
  }

  /** Promedio por tramo (ticket promedio, atraso de llegada). */
  private async avgTrend<T>(src: (w: Which) => Promise<T[]>, date: (x: T) => Date, keep: (x: T) => boolean, value: (x: T) => number): Promise<MetricResult> {
    const [cur, prev] = await Promise.all([src.call(this, "cur"), src.call(this, "prev")]);
    const avg = (rows: T[]) => {
      const k = rows.filter(keep);
      return k.length ? round1(k.reduce((acc, x) => acc + value(x), 0) / k.length) : 0;
    };
    const kept = cur.filter(keep);
    const sums = bucketSeries(this.range, kept, date, value);
    const counts = bucketSeries(this.range, kept, date);
    return {
      shape: "trend",
      value: avg(cur),
      previous: prev.some(keep) ? avg(prev) : null,
      series: sums.map((s, i) => ({ label: s.label, value: counts[i].value ? round1(s.value / counts[i].value) : 0 })),
    };
  }

  // -------------------------------------------------------------------------
  // Metricas
  // -------------------------------------------------------------------------

  async compute(id: string): Promise<MetricResult> {
    const notCancelled = (a: { status: string }) => a.status !== "CANCELLED";
    const startAt = (a: { startAt: Date }) => a.startAt;

    switch (id) {
      // Inicio del CRM
      case "appointments_today":
        return { shape: "snapshot", value: await this.countAppointments(this.today, addDaysToDateString(this.today, 1)) };
      case "appointments_week": {
        const monday = addDaysToDateString(this.today, -((weekdayOf(this.today) + 6) % 7));
        return { shape: "snapshot", value: await this.countAppointments(monday, addDaysToDateString(monday, 7)) };
      }
      case "projected_revenue":
        return this.projectedRevenue();
      case "leads_by_priority": {
        const rows = await prisma.crmLead.groupBy({
          by: ["priority"],
          where: { clinicId: this.clinicId, archived: false, converted: false, ...this.stageWhere() },
          _count: { id: true },
        });
        const counts = new Map(rows.map((r) => [r.priority, r._count.id]));
        return breakdown(
          [
            { label: "Urgente", value: counts.get("urgent") ?? 0, color: "#e34948" },
            { label: "Alta", value: counts.get("high") ?? 0, color: "#eda100" },
            { label: "Media", value: counts.get("medium") ?? 0, color: "#50c9d5" },
            { label: "Baja", value: counts.get("low") ?? 0, color: "#c3ced6" },
          ],
          { keepOrder: true }
        );
      }
      case "campaign_results":
        return this.campaignResults();
      case "pending_tasks":
        return this.pendingTasks();

      // Agenda
      case "appointments":
        return this.countTrend(this.appointments, startAt, notCancelled);
      case "appointments_completed":
        return this.countTrend(this.appointments, startAt, (a) => a.status === "COMPLETED");
      case "attendance_rate":
        return this.rateTrend(this.appointments, startAt, (a) => a.status === "COMPLETED", (a) => a.status === "COMPLETED" || a.status === "NO_SHOW");
      case "no_show_rate":
        return this.rateTrend(this.appointments, startAt, (a) => a.status === "NO_SHOW", (a) => a.status === "COMPLETED" || a.status === "NO_SHOW");
      case "cancellation_rate":
        return this.rateTrend(this.appointments, startAt, (a) => a.status === "CANCELLED", () => true);
      case "confirmation_rate":
        return this.rateTrend(this.appointments, startAt, (a) => a.status === "CONFIRMED" || a.status === "COMPLETED", notCancelled);
      case "online_bookings":
        return this.countTrend(this.appointments, startAt, (a) => a.createdBy === null);
      case "appointments_by_status": {
        const counts = tally(await this.appointments("cur"), (a) => a.status);
        return breakdown(
          Object.entries(APPOINTMENT_STATUS).map(([key, s]) => ({ label: s.label, value: counts.get(key) ?? 0, color: s.color })),
          { keepOrder: true }
        );
      }
      case "appointments_by_source": {
        const rows = (await this.appointments("cur")).filter(notCancelled);
        const online = rows.filter((a) => a.createdBy === null).length;
        return breakdown(
          [
            { label: "Equipo", value: rows.length - online },
            { label: "Reserva online", value: online },
          ],
          { keepOrder: true }
        );
      }
      case "appointments_by_doctor": {
        const rows = (await this.appointments("cur")).filter(notCancelled);
        const names = await this.userNames(rows.map((a) => a.doctorId));
        return breakdown(Array.from(tally(rows, (a) => a.doctorId), ([k, v]) => ({ label: names.get(k) ?? "Profesional", value: v })));
      }
      case "hours_by_box": {
        const [rows, boxes] = await Promise.all([
          this.appointments("cur"),
          this.load("boxes", () => prisma.box.findMany({ where: { clinicId: this.clinicId }, select: { id: true, name: true } })),
        ]);
        const names = new Map(boxes.map((b) => [b.id, b.name]));
        const hours = tally(rows.filter(notCancelled), (a) => a.boxId, (a) => (a.endAt.getTime() - a.startAt.getTime()) / HOUR);
        return breakdown(Array.from(hours, ([k, v]) => ({ label: names.get(k) ?? "Box", value: v })));
      }
      case "appointments_by_weekday": {
        const counts = tally((await this.appointments("cur")).filter(notCancelled), (a) => WEEKDAYS[(weekdayOf(chileDateString(a.startAt)) + 6) % 7]);
        return breakdown(WEEKDAYS.map((d) => ({ label: d, value: counts.get(d) ?? 0 })), { keepOrder: true, keepZeros: true });
      }
      case "appointments_by_hour": {
        const counts = tally((await this.appointments("cur")).filter(notCancelled), (a) => formatChileTime(a.startAt).slice(0, 2));
        const hours = Array.from(counts.keys()).map(Number);
        if (!hours.length) return breakdown([]);
        const items: BreakdownItem[] = [];
        for (let h = Math.min(...hours); h <= Math.max(...hours); h++) {
          const key = `${h}`.padStart(2, "0");
          items.push({ label: `${key}:00`, value: counts.get(key) ?? 0 });
        }
        // Las horas tienen orden propio, asi que no se juntan en "Otros".
        return { shape: "breakdown", total: items.reduce((a, i) => a + i.value, 0), items };
      }
      case "arrivals":
        return this.countTrend(this.appointments, startAt, (a) => a.arrivedAt !== null);
      case "arrival_delay":
        return this.avgTrend(
          this.appointments,
          startAt,
          (a) => a.arrivedAt !== null,
          (a) => Math.max(0, (a.arrivedAt!.getTime() - a.startAt.getTime()) / 60_000)
        );
      case "agenda_today":
        return this.agendaToday();

      // Pacientes
      case "new_patients":
        return this.countTrend((w) => this.dates("patient", w), (d) => d);
      case "active_patients":
        return { shape: "snapshot", value: await prisma.patient.count({ where: { clinicId: this.clinicId, isActive: true } }) };
      case "attended_patients":
        return this.attendedPatients(false);
      case "returning_rate":
        return this.attendedPatients(true);
      case "patients_by_gender":
      case "patients_by_age": {
        const patients = await this.load("activePatients", () =>
          prisma.patient.findMany({ where: { clinicId: this.clinicId, isActive: true }, select: { gender: true, birthDate: true } })
        );
        if (id === "patients_by_gender") {
          const counts = tally(patients, (p) => normalizeGender(p.gender));
          return breakdown(["Femenino", "Masculino", "Otro", "Sin dato"].map((g) => ({ label: g, value: counts.get(g) ?? 0 })), { keepOrder: true });
        }
        const counts = tally(patients, (p) => ageGroup(p.birthDate, this.today));
        return breakdown(AGE_GROUPS.map((g) => ({ label: g, value: counts.get(g) ?? 0 })), { keepOrder: true, keepZeros: true });
      }
      case "portal_accounts":
        return this.countTrend((w) => this.dates("patientAccount", w), (d) => d);

      // Finanzas
      case "revenue":
        return this.countTrend(this.income, (p) => p.at, () => true, (p) => p.amount);
      case "pending_payments":
        return this.owedNow();
      case "avg_ticket":
        return this.avgTrend(this.collected, (p) => p.at, (p) => p.amount > 0, (p) => p.amount);
      case "revenue_by_treatment": {
        const paid = await this.collected("cur");
        return breakdown(Array.from(tally(paid, (p) => (p.amount > 0 ? p.treatment ?? "Sin detalle" : null), (p) => p.amount), ([label, value]) => ({ label, value })));
      }
      case "revenue_by_doctor": {
        const paid = (await this.collected("cur")).filter((p) => p.amount > 0);
        const names = await this.userNames(paid.flatMap((p) => (p.doctorId ? [p.doctorId] : [])));
        const sums = tally(paid, (p) => p.doctorId ?? "", (p) => p.amount);
        return breakdown(Array.from(sums, ([k, v]) => ({ label: k ? names.get(k) ?? "Profesional" : "Sin profesional asociado", value: v })));
      }
      case "payment_status": {
        const counts = tally((await this.appointments("cur")).filter(notCancelled), (a) => a.paymentStatus);
        return breakdown(
          Object.entries(PAYMENT_STATUS).map(([k, s]) => ({ label: s.label, value: counts.get(k) ?? 0, color: s.color })),
          { keepOrder: true }
        );
      }
      case "cash_income":
        return this.countTrend(this.cashIn, (c) => c.at, () => true, (c) => c.amount);
      case "cash_expense":
        return this.countTrend(this.cashOut, (c) => c.at, () => true, (c) => c.amount);
      case "cash_net":
        return this.countTrend(this.cashNet, (c) => c.at, () => true, (c) => c.amount);
      case "payouts":
        return this.countTrend(
          this.invoices,
          (i) => {
            // El mes de la boleta cae en el tramo de su primer dia (o en el primero si el mes partio antes).
            const first = `${i.month}-01`;
            return chileLocalToDate(first < this.range.start ? this.range.start : first, "12:00");
          },
          (i) => i.status !== "CANCELLED",
          (i) => num(i.netAmount)
        );
      case "invoices_by_status": {
        const counts = tally(await this.invoices("cur"), (i) => i.status);
        return breakdown(
          Object.entries(INVOICE_STATUS).map(([k, s]) => ({ label: s.label, value: counts.get(k) ?? 0, color: s.color })),
          { keepOrder: true }
        );
      }

      // Tratamientos
      case "treatments_performed":
        return this.countTrend(this.performed, (t) => t.performedAt);
      case "top_treatments":
        return breakdown(Array.from(tally(await this.performed("cur"), (t) => t.treatment.name), ([label, value]) => ({ label, value })));
      case "fonasa_codes": {
        const rows = (await this.performed("cur")).filter((t) => t.treatment.fonasaCode);
        return breakdown(
          Array.from(tally(rows, (t) => `${t.treatment.fonasaCode} · ${t.treatment.name}`), ([label, value]) => ({ label, value }))
        );
      }
      case "new_plans":
        return this.countTrend(this.plans, (p) => p.createdAt);
      case "plans_by_status": {
        const counts = tally(await this.plans("cur"), (p) => p.status);
        return breakdown(
          Object.entries(PLAN_STATUS).map(([k, s]) => ({ label: s.label, value: counts.get(k) ?? 0, color: s.color })),
          { keepOrder: true }
        );
      }
      case "active_plans":
        return { shape: "snapshot", value: await prisma.treatmentPlan.count({ where: { clinicId: this.clinicId, status: "ACTIVE" } }) };

      // Atencion clinica
      case "clinical_visits":
        return this.countTrend((w) => this.dates("clinicalVisit", w), (d) => d);
      case "clinical_records":
        return this.countTrend((w) => this.dates("clinicalRecord", w), (d) => d);
      case "observations":
        return this.countTrend((w) => this.dates("observation", w), (d) => d);
      case "imaging":
        return this.countTrend(this.imaging, (i) => i.studiedAt);
      case "imaging_by_status": {
        const counts = tally(await this.imaging("cur"), (i) => {
          const s = (i.status || "sin estado").trim();
          return s.charAt(0).toUpperCase() + s.slice(1);
        });
        return breakdown(Array.from(counts, ([label, value]) => ({ label, value })));
      }

      // CRM
      case "new_leads":
        return this.countTrend(this.leads, (l) => l.createdAt);
      case "lead_conversion":
        return this.rateTrend(this.leads, (l) => l.createdAt, (l) => l.converted, () => true);
      case "leads_by_channel":
        return breakdown(
          Array.from(tally(await this.leads("cur"), (l) => (l.channel || "Sin canal").trim()), ([label, value]) => ({
            label: label.charAt(0).toUpperCase() + label.slice(1),
            value,
          }))
        );
      case "pipeline_by_stage": {
        const columns = await prisma.leadColumn.findMany({
          where: { clinicId: this.clinicId },
          orderBy: [{ pipeline: { position: "asc" } }, { position: "asc" }],
          select: { name: true, pipeline: { select: { name: true } }, _count: { select: { leads: { where: { archived: false, converted: false } } } } },
        });
        // Las etapas van en el orden del CRM, no por tamaño. Con varios embudos, cada etapa dice de cuál es.
        const several = new Set(columns.map((c) => c.pipeline?.name ?? "")).size > 1;
        return breakdown(
          columns.map((c) => ({ label: several && c.pipeline ? `${c.pipeline.name} · ${c.name}` : c.name, value: c._count.leads })),
          { keepOrder: true, keepZeros: true }
        );
      }
      case "leads_by_temperature": {
        const rows = await prisma.crmLead.groupBy({
          by: ["aiTemperature"],
          where: { clinicId: this.clinicId, archived: false, converted: false },
          _count: { id: true },
        });
        const counts = new Map(rows.map((r) => [r.aiTemperature ?? "", r._count.id]));
        return breakdown(
          [
            { label: TEMPERATURE.HOT, value: counts.get("HOT") ?? 0, color: "#e34948" },
            { label: TEMPERATURE.WARM, value: counts.get("WARM") ?? 0, color: "#eda100" },
            { label: TEMPERATURE.COLD, value: counts.get("COLD") ?? 0, color: "#2a78d6" },
            { label: "Sin analizar", value: counts.get("") ?? 0, color: "#c3ced6" },
          ],
          { keepOrder: true }
        );
      }
      case "pipeline_value": {
        const sum = await prisma.crmLead.aggregate({
          where: { clinicId: this.clinicId, archived: false, converted: false, ...(await this.openLeadsWhere()) },
          _sum: { estimatedBudget: true },
        });
        return { shape: "snapshot", value: num(sum._sum.estimatedBudget) };
      }
      case "overdue_followups":
        return this.overdueFollowups();
      case "crm_messages":
        return this.countTrend(this.messages, (msg) => msg.createdAt);
      case "messages_by_direction": {
        const counts = tally(await this.messages("cur"), (msg) => (msg.direction === "INBOUND" ? "in" : "out"));
        return breakdown(
          [
            { label: "Recibidos", value: counts.get("in") ?? 0 },
            { label: "Enviados", value: counts.get("out") ?? 0 },
          ],
          { keepOrder: true }
        );
      }

      // Equipo
      case "professionals":
        return {
          shape: "snapshot",
          value: await prisma.clinicMembership.count({
            where: { clinicId: this.clinicId, status: "ACTIVE", user: { role: "DOCTOR", status: "ACTIVE" } },
          }),
        };
      case "hours_by_doctor": {
        const rows = (await this.appointments("cur")).filter((a) => a.status === "COMPLETED");
        const names = await this.userNames(rows.map((a) => a.doctorId));
        const hours = tally(rows, (a) => a.doctorId, (a) => (a.endAt.getTime() - a.startAt.getTime()) / HOUR);
        return breakdown(Array.from(hours, ([k, v]) => ({ label: names.get(k) ?? "Profesional", value: v })));
      }
      case "alerts_by_type": {
        const rows = await prisma.internalAlert.groupBy({
          by: ["eventType"],
          where: {
            clinicId: this.clinicId,
            createdAt: { gte: this.win.cur.from, lt: this.win.cur.to },
            // Las vacaciones se guardan como alertas, pero no son avisos.
            OR: [{ referenceType: null }, { referenceType: { notIn: ["VACATION", "VACATION_LIMIT"] } }],
          },
          _count: { id: true },
        });
        return breakdown(rows.map((r) => ({ label: ALERT_TYPE[r.eventType] ?? r.eventType, value: r._count.id })));
      }
      case "pending_vacations": {
        const pending = (await VacationsService.listByClinic(this.clinicId)).filter((v) => v.status === "pending");
        const fmt = (d: string) => d.split("-").reverse().join("-");
        return {
          shape: "list",
          total: pending.length,
          rows: pending.slice(0, 20).map((v) => ({
            id: v.id,
            primary: v.userName || v.userEmail,
            secondary: v.note || undefined,
            meta: `${fmt(v.startDate)} al ${fmt(v.endDate)}`,
            status: { label: "Por aprobar", tone: "warn" as const },
          })),
        };
      }
    }
    const moduleResult = await this.moduleMetric(id);
    if (moduleResult) return moduleResult;
    throw new Error(`Métrica desconocida: ${id}`);
  }

  /** Ventana del periodo (o del anterior) para las consultas de 1.3. */
  private between(w: Which) {
    return { gte: this.win[w].from, lt: this.win[w].to };
  }

  /** 1.3 · Widgets que antes eran «Próximamente». Definiciones en src/lib/dashboard/catalog.ts. */
  private async moduleMetric(id: string): Promise<MetricResult | null> {
    const at = <T extends { at: Date }>(x: T) => x.at;
    switch (id) {
      case "waitlist_recovered":
        return this.countTrend(
          (w) =>
            this.load(`waitlistRecovered:${w}`, async () =>
              (await prisma.waitlistOffer.findMany({ where: { clinicId: this.clinicId, status: "ACCEPTED", respondedAt: this.between(w), ...this.doctorWhere() }, select: { respondedAt: true } })).map((o) => ({ at: o.respondedAt! }))
            ),
          at
        );
      case "waitlist_active":
        return { shape: "snapshot", value: await prisma.waitlistEntry.count({ where: { clinicId: this.clinicId, status: { in: ["ACTIVE", "OFFERED"] }, ...this.doctorWhere() } }) };
      case "self_rescheduled":
        return this.countTrend(
          (w) =>
            this.load(`selfRescheduled:${w}`, async () =>
              (await prisma.appointment.findMany({ where: { clinicId: this.clinicId, rescheduledAt: this.between(w), rescheduledVia: { not: null }, ...this.doctorWhere() }, select: { rescheduledAt: true } })).map((a) => ({ at: a.rescheduledAt! }))
            ),
          at
        );
      case "confirmations_by_channel": {
        const rows = await prisma.appointment.findMany({ where: { clinicId: this.clinicId, startAt: this.between("cur"), confirmedAt: { not: null }, ...this.doctorWhere() }, select: { confirmedVia: true } });
        const label: Record<string, string> = { link: "Enlace del recordatorio", portal: "Portal del paciente", whatsapp: "WhatsApp", reception: "Recepción" };
        const counts = tally(rows, (r) => r.confirmedVia ?? "reception");
        return breakdown(Array.from(counts, ([k, v]) => ({ label: label[k] ?? "Otro", value: v })));
      }
      case "group_sessions":
        return this.countTrend(
          (w) =>
            this.load(`groupSessions:${w}`, async () =>
              (await prisma.groupSession.findMany({ where: { clinicId: this.clinicId, startAt: this.between(w), status: { not: "CANCELLED" }, ...this.doctorWhere() }, select: { startAt: true } })).map((g) => ({ at: g.startAt }))
            ),
          at
        );
      case "nps_by_doctor": {
        const rows = await prisma.satisfactionSurvey.findMany({
          where: { clinicId: this.clinicId, respondedAt: this.between("cur"), score: { not: null } },
          select: { score: true, appointment: { select: { doctorId: true } } },
        });
        const data = rows.map((r) => ({ doctorId: r.appointment?.doctorId ?? null, score: r.score! }));
        const names = await this.userNames(data.flatMap((d) => (d.doctorId ? [d.doctorId] : [])));
        const list = npsByDoctor(data, names);
        return { shape: "list", total: data.length, rows: list };
      }
      case "review_feedback":
        return this.countTrend(
          (w) => this.load(`reviewFeedback:${w}`, async () => (await prisma.reviewFeedback.findMany({ where: { clinicId: this.clinicId, createdAt: this.between(w) }, select: { createdAt: true } })).map((r) => ({ at: r.createdAt }))),
          at
        );
      case "consents_by_status": {
        const rows = await prisma.consentRequest.findMany({ where: { clinicId: this.clinicId, createdAt: this.between("cur") }, select: { status: true, expiresAt: true } });
        return breakdown(consentBreakdown(rows, this.now), { keepOrder: true });
      }
      case "expenses_by_cost_center": {
        const rows = await prisma.expense.findMany({
          where: { clinicId: this.clinicId, status: { not: "VOIDED" }, date: { gte: this.range.start, lt: this.range.end } },
          select: { amount: true, costCenter: { select: { name: true } } },
        });
        return breakdown(sumByName(rows, (r) => r.costCenter?.name, (r) => r.amount, "Sin centro de costo"));
      }
      case "cash_projection": {
        const p = await projectionFor(this.clinicId, this.now);
        return { shape: "snapshot", value: p.totals.net };
      }
      case "cash_count_by_shift": {
        const shifts = await prisma.cashShift.findMany({
          where: { clinicId: this.clinicId, status: "CLOSED", closedAt: this.between("cur") },
          orderBy: { closedAt: "desc" },
          take: 40,
          select: { id: true, closedAt: true, expectedTotal: true, countedTotal: true, difference: true, counts: true, holderId: true, register: { select: { name: true } } },
        });
        const names = await this.userNames(shifts.map((x) => x.holderId));
        const rows = shiftRows(
          shifts.map((x) => ({ id: x.id, registerName: x.register.name, holderName: names.get(x.holderId) ?? "Responsable", closedAt: x.closedAt!, expectedTotal: x.expectedTotal, countedTotal: x.countedTotal, difference: x.difference, counts: x.counts })),
          (d) => formatChile(d, "short")
        );
        return { shape: "list", total: rows.length, rows };
      }
      case "sales_by_agreement": {
        const rows = await prisma.agreementReceivable.findMany({ where: { clinicId: this.clinicId, status: { not: "VOIDED" }, createdAt: this.between("cur") }, select: { amount: true, agreement: { select: { name: true } } } });
        return breakdown(sumByName(rows, (r) => r.agreement.name, (r) => r.amount, "Convenio"));
      }
      case "inventory_alerts": {
        const products = await prisma.inventoryProduct.findMany({
          where: { clinicId: this.clinicId, archived: false },
          select: { id: true, name: true, unit: true, minStock: true, stocks: { select: { quantity: true, expiresAt: true } } },
        });
        const rows = stockAlertRows(products, this.now);
        return { shape: "list", total: rows.length, rows: rows.slice(0, 40) };
      }
      case "supplies_running_out":
        return suppliesRunningOut(this.clinicId, this.now);
      case "supply_spend":
        return this.countTrend(
          (w) =>
            this.load(`supplySpend:${w}`, async () =>
              (await prisma.inventoryMovement.findMany({ where: { clinicId: this.clinicId, kind: "IN", unitCost: { not: null }, createdAt: this.between(w) }, select: { createdAt: true, quantity: true, unitCost: true } })).map((r) => ({ at: r.createdAt, amount: Math.abs(r.quantity) * r.unitCost! }))
            ),
          at,
          () => true,
          (r) => r.amount
        );
      case "equipment_status":
        return equipmentStatus(this.clinicId, this.now);
      case "maintenance_cost":
        return this.countTrend(
          (w) =>
            this.load(`maintenanceCost:${w}`, async () =>
              (await prisma.resourceMaintenance.findMany({ where: { clinicId: this.clinicId, cost: { not: null }, performedAt: this.between(w) }, select: { performedAt: true, cost: true } })).map((r) => ({ at: r.performedAt, amount: r.cost! }))
            ),
          at,
          () => true,
          (r) => r.amount
        );
      case "upcoming_events":
        return upcomingEvents(this.clinicId, this.now);
      case "kine_room":
        return kineRoom(this.clinicId, this.now);
      case "patients_without_next":
        return patientsWithoutNext(this.clinicId, this.now);
      case "branch_comparison":
        return branchComparison(this.userId, this.now);
      case "lab_orders": {
        const rows = await prisma.examOrder.findMany({ where: { clinicId: this.clinicId, createdAt: this.between("cur"), ...this.doctorWhere() }, select: { status: true } });
        return breakdown(examBreakdown(rows.map((r) => r.status)), { keepOrder: true });
      }
      case "adverse_events": {
        const rows = await prisma.adverseEvent.findMany({ where: { clinicId: this.clinicId, occurredAt: this.between("cur") }, select: { severity: true } });
        return breakdown(adverseBreakdown(rows.map((r) => r.severity)), { keepOrder: true });
      }
      case "google_reviews": {
        const g = await GoogleReputationService.overview(this.clinicId);
        if (!g.summary) return { shape: "list", total: 0, rows: [], unavailable: "Conecta la ficha de Google en CRM › Reputación." };
        return { shape: "list", total: g.summary.total ?? 0, rows: reputationWidgetRows(g.summary) };
      }
      case "online_payments": {
        const rows = await prisma.payment.findMany({ where: { clinicId: this.clinicId, createdAt: this.between("cur") }, select: { status: true } });
        return breakdown(onlinePaymentBreakdown(rows.map((r) => r.status)), { keepOrder: true });
      }
      case "prescriptions_issued":
        return this.countTrend(
          (w) =>
            this.load(`prescriptions:${w}`, async () =>
              (await prisma.prescription.findMany({ where: { clinicId: this.clinicId, voidedAt: null, createdAt: this.between(w), ...this.doctorWhere() }, select: { createdAt: true } })).map((r) => ({ at: r.createdAt }))
            ),
          at
        );
      case "maintenances":
        return this.countTrend(
          (w) => this.load(`maintenances:${w}`, async () => (await prisma.resourceMaintenance.findMany({ where: { clinicId: this.clinicId, performedAt: this.between(w) }, select: { performedAt: true } })).map((r) => ({ at: r.performedAt }))),
          at
        );
      case "automation_runs": {
        const [appointmentRuns, flowRuns] = await Promise.all([
          prisma.automationRun.findMany({ where: { clinicId: this.clinicId, createdAt: this.between("cur") }, select: { status: true } }),
          prisma.crmFlowRun.findMany({ where: { clinicId: this.clinicId, createdAt: this.between("cur") }, select: { status: true } }),
        ]);
        return breakdown(automationBreakdown(appointmentRuns.map((r) => r.status), flowRuns.map((r) => r.status)), { keepOrder: true });
      }
      case "response_time":
        return this.avgTrend(
          (w) =>
            this.load(`responseTime:${w}`, async () => {
              // Se miran también los 7 días anteriores, para alcanzar el mensaje que esperaba respuesta.
              const from = new Date(this.win[w].from.getTime() - 7 * 24 * HOUR);
              const msgs = await prisma.crmLeadMessage.findMany({
                where: { lead: { clinicId: this.clinicId, ...this.stageWhere() }, createdAt: { gte: from, lt: this.win[w].to } },
                select: { leadId: true, createdAt: true, direction: true },
              });
              const times = responseTimes(msgs.map((m) => ({ threadId: m.leadId, at: m.createdAt, direction: m.direction === "inbound" ? ("INBOUND" as const) : ("OUTBOUND" as const) })));
              return times.filter((t) => t.at >= this.win[w].from);
            }),
          at,
          () => true,
          (t) => t.minutes
        );
      case "meta_messages":
        return this.metaMessages();
    }
    return null;
  }

  /** Mensajes de la bandeja (MongoDB). Sin MongoDB configurado, el widget dice «Sin datos». */
  private async metaMessages(): Promise<MetricResult> {
    type Coll = { find(q: unknown, o?: unknown): { toArray(): Promise<Array<{ createdAt: Date }>> } };
    const load = async (w: Which) => {
      const db = await getChatDb("real");
      const coll = db.collection("meta_chat_messages") as Coll;
      const rows = await coll.find({ clinicId: this.clinicId, createdAt: { $gte: this.win[w].from, $lt: this.win[w].to } }, { projection: { createdAt: 1 } }).toArray();
      return rows.map((r) => ({ at: new Date(r.createdAt) }));
    };
    try {
      const [cur, prev] = await Promise.all([load("cur"), load("prev")]);
      return this.countTrend((w) => Promise.resolve(w === "cur" ? cur : prev), (x) => x.at);
    } catch {
      return { shape: "trend", value: 0, previous: null, series: [], unavailable: "La bandeja de WhatsApp e Instagram no está conectada a su base de datos." };
    }
  }

  private async agendaToday(): Promise<MetricResult> {
    const from = chileLocalToDate(this.today, "00:00");
    const to = new Date(from.getTime() + 24 * HOUR);
    const rows = await prisma.appointment.findMany({
      where: { clinicId: this.clinicId, startAt: { gte: from, lt: to }, ...this.doctorWhere() },
      orderBy: { startAt: "asc" },
      take: 40,
      select: {
        id: true,
        startAt: true,
        status: true,
        patient: { select: { firstName: true, lastName: true } },
        doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
        box: { select: { name: true } },
        treatmentPlan: { select: { name: true } },
      },
    });
    const list: ListRow[] = rows.map((a) => ({
      id: a.id,
      meta: formatChileTime(a.startAt),
      primary: fullName(a.patient),
      secondary: [a.treatmentPlan?.name, fullName(a.doctor.profile), a.box.name].filter(Boolean).join(" · "),
      status: { label: APPOINTMENT_STATUS[a.status].label, tone: APPOINTMENT_STATUS[a.status].tone },
    }));
    return { shape: "list", total: rows.filter((a) => a.status !== "CANCELLED").length, rows: list };
  }

  /** Citas no canceladas entre dos dias (YYYY-MM-DD, el segundo sin incluir). */
  private countAppointments(fromDay: string, toDay: string) {
    return prisma.appointment.count({
      where: {
        clinicId: this.clinicId,
        status: { not: "CANCELLED" },
        startAt: { gte: chileLocalToDate(fromDay, "00:00"), lt: chileLocalToDate(toDay, "00:00") },
        ...this.doctorWhere(),
      },
    });
  }

  /**
   * Cuánto vas a ganar: presupuesto de las oportunidades abiertas por la probabilidad de su etapa (la
   * misma regla del pronóstico de Interesados). El mes sale de la fecha de seguimiento; sin fecha o con
   * la fecha ya pasada, cuenta en el mes en curso. Más allá del mes siguiente no se proyecta.
   */
  private async projectedRevenue(): Promise<MetricResult> {
    const columns = await prisma.leadColumn.findMany({
      where: { clinicId: this.clinicId },
      orderBy: [{ pipelineId: "asc" }, { position: "asc" }],
      select: { id: true, name: true, color: true, position: true, pipelineId: true, probability: true },
    });
    // Cada embudo estima sus probabilidades con sus propias etapas.
    const byPipeline = new Map<string, typeof columns>();
    for (const c of columns) {
      const k = c.pipelineId ?? "";
      if (!byPipeline.has(k)) byPipeline.set(k, []);
      byPipeline.get(k)!.push(c);
    }
    const probability = new Map<string, number>();
    for (const list of Array.from(byPipeline.values())) {
      for (const [id, p] of Array.from(stageProbabilities(list))) probability.set(id, p);
    }
    const openIds = columns.filter((c) => stageKindOf(c) === "open").map((c) => c.id);
    const leads = await prisma.crmLead.findMany({
      where: { clinicId: this.clinicId, archived: false, converted: false, columnId: { in: openIds }, estimatedBudget: { gt: 0 }, ...this.stageWhere() },
      select: { columnId: true, estimatedBudget: true, followUpDate: true },
    });
    const thisMonth = this.today.slice(0, 7);
    const [y, mo] = thisMonth.split("-").map(Number);
    const nextMonth = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
    let cur = 0;
    let next = 0;
    for (const l of leads) {
      const value = (num(l.estimatedBudget) * (probability.get(l.columnId) ?? 0)) / 100;
      const month = l.followUpDate && l.followUpDate > this.now ? chileDateString(l.followUpDate).slice(0, 7) : thisMonth;
      if (month === thisMonth) cur += value;
      else if (month === nextMonth) next += value;
    }
    const monthName = (ym: string) => {
      const d = new Date(`${ym}-15T12:00:00Z`);
      const s = new Intl.DateTimeFormat("es-CL", { month: "long", timeZone: "UTC" }).format(d);
      return s.charAt(0).toUpperCase() + s.slice(1);
    };
    return breakdown(
      [
        { label: `${monthName(thisMonth)} (este mes)`, value: Math.round(cur), color: "#1d9aa6" },
        { label: `${monthName(nextMonth)} (próximo)`, value: Math.round(next), color: "#50c9d5" },
      ],
      { keepOrder: true, keepZeros: true }
    );
  }

  private async campaignResults(): Promise<MetricResult> {
    const since = new Date(this.now.getTime() - 60 * 24 * HOUR);
    const rows = await prisma.crmEmailCampaign.findMany({
      where: {
        clinicId: this.clinicId,
        OR: [{ status: { in: ["scheduled", "sending"] } }, { status: "sent", sentAt: { gte: since } }],
      },
      orderBy: [{ sentAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }],
      take: 20,
      select: { id: true, name: true, status: true, recipients: true, delivered: true, opened: true, clicked: true, scheduledAt: true, sentAt: true },
    });
    const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "info" | "off" }> = {
      scheduled: { label: "Programada", tone: "info" },
      sending: { label: "Enviando", tone: "warn" },
      sent: { label: "Enviada", tone: "ok" },
    };
    return {
      shape: "list",
      total: rows.length,
      rows: rows.map((c) => {
        const base = c.delivered || c.recipients;
        const rate = (n: number) => (base ? `${Math.round((n / base) * 100)}%` : "0%");
        const when = c.sentAt ?? c.scheduledAt;
        return {
          id: c.id,
          primary: c.name,
          secondary: `${c.recipients} enviados · ${rate(c.opened)} abrieron · ${rate(c.clicked)} clics`,
          meta: when ? chileDateString(when).split("-").reverse().join("-") : undefined,
          status: STATUS[c.status] ?? { label: c.status, tone: "off" as const },
        };
      }),
    };
  }

  private async pendingTasks(): Promise<MetricResult> {
    const where = { clinicId: this.clinicId, status: "OPEN" as const, isBatch: false };
    const [total, rows] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        take: 20,
        select: { id: true, title: true, dueAt: true, assignedTo: { select: { profile: { select: { firstName: true, lastName: true } } } }, lead: { select: { name: true } } },
      }),
    ]);
    return {
      shape: "list",
      total,
      rows: rows.map((t) => {
        const overdue = t.dueAt ? t.dueAt < this.now : false;
        const today = t.dueAt ? chileDateString(t.dueAt) === this.today : false;
        return {
          id: t.id,
          primary: t.title,
          secondary: [t.lead?.name, fullName(t.assignedTo?.profile) || "Del equipo"].filter(Boolean).join(" · "),
          meta: t.dueAt ? chileDateString(t.dueAt).split("-").reverse().join("-") : undefined,
          status: overdue && !today ? { label: "Vencida", tone: "err" as const } : today ? { label: "Hoy", tone: "warn" as const } : { label: "Pendiente", tone: "info" as const },
        };
      }),
    };
  }

  private async overdueFollowups(): Promise<MetricResult> {
    const where = { clinicId: this.clinicId, archived: false, converted: false, followUpDate: { lt: this.now }, ...(await this.openLeadsWhere()) };
    const [total, rows] = await Promise.all([
      prisma.crmLead.count({ where }),
      prisma.crmLead.findMany({
        where,
        orderBy: { followUpDate: "asc" },
        take: 20,
        select: { id: true, name: true, channel: true, followUpDate: true, column: { select: { name: true } } },
      }),
    ]);
    return {
      shape: "list",
      total,
      rows: rows.map((l) => {
        const days = Math.max(1, Math.floor((this.now.getTime() - l.followUpDate!.getTime()) / (24 * HOUR)));
        return {
          id: l.id,
          primary: l.name,
          secondary: [l.column.name, l.channel].filter(Boolean).join(" · "),
          meta: chileDateString(l.followUpDate!).split("-").reverse().join("-"),
          status: { label: days === 1 ? "Hace 1 día" : `Hace ${days} días`, tone: days > 7 ? ("err" as const) : ("warn" as const) },
        };
      }),
    };
  }

  /** Pacientes distintos atendidos y, con `returning`, el % que ya se habia atendido antes. */
  private async attendedPatients(returning: boolean): Promise<MetricResult> {
    const [cur, prev] = await Promise.all([this.appointments("cur"), this.appointments("prev")]);
    const done = (rows: typeof cur) => rows.filter((a) => a.status === "COMPLETED");
    const curDone = done(cur);
    const prevDone = done(prev);

    let firstVisit = new Map<string, Date>();
    if (returning) {
      const ids = Array.from(new Set([...curDone, ...prevDone].map((a) => a.patientId)));
      const rows = ids.length
        ? await prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: this.clinicId, status: "COMPLETED", patientId: { in: ids } },
            _min: { startAt: true },
          })
        : [];
      firstVisit = new Map(rows.map((r) => [r.patientId, r._min.startAt!]));
    }

    const measure = (rows: typeof cur, since: Date) => {
      const patients = new Set(rows.map((a) => a.patientId));
      if (!returning) return patients.size;
      let back = 0;
      for (const id of Array.from(patients)) {
        const first = firstVisit.get(id);
        if (first && first < since) back += 1;
      }
      return pct(back, patients.size);
    };

    const series = this.range.buckets.map((b) => {
      const rows = curDone.filter((a) => bucketIndex([b], chileDateString(a.startAt)) === 0);
      return { label: b.label, value: measure(rows, chileLocalToDate(b.start, "00:00")) };
    });
    return {
      shape: "trend",
      value: measure(curDone, this.win.cur.from),
      previous: returning && !prevDone.length ? null : measure(prevDone, this.win.prev.from),
      series,
    };
  }
}

/** Calcula varias metricas del mismo periodo. Una metrica que falla no tumba a las demas. */
export async function computeMetrics(clinicId: string, range: PeriodRange, ids: string[], now = new Date(), filters: MetricFilters = {}, userId: string | null = null) {
  const service = new DashboardMetrics(clinicId, range, now, filters, userId);
  const out: Record<string, MetricResult | { error: string }> = {};
  await Promise.all(
    ids.map(async (id) => {
      if (!METRIC_BY_ID.has(id) || isTool(id)) {
        out[id] = { error: "Métrica desconocida." };
        return;
      }
      try {
        out[id] = await service.compute(id);
      } catch (error) {
        console.error(`Error calculando la métrica ${id}:`, error);
        out[id] = { error: "No se pudo calcular." };
      }
    })
  );
  return out;
}

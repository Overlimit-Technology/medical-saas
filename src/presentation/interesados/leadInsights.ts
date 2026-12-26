/**
 * Lo que se calcula de cada interesado para el tablero, la lista y el inicio del CRM: último
 * contacto, próximo paso, etapa abierta o cerrada, filtros rápidos y las cifras del resumen.
 * Funciones puras (sin React) para poder usarlas en cualquier pantalla.
 */
import type { Lead } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";

export const DAY = 86_400_000;

export type StageKind = "open" | "won" | "lost";

export const isWonColumn = (c: Pick<PipelineColumn, "name">) => c.name.toLowerCase().includes("ganad");
export const isLostColumn = (c: Pick<PipelineColumn, "name">) => c.name.toLowerCase().includes("perdid");
export const stageKindOf = (c: Pick<PipelineColumn, "name"> | undefined): StageKind =>
  !c ? "open" : isWonColumn(c) ? "won" : isLostColumn(c) ? "lost" : "open";

export const money = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;

/** "$1,2 M", "$850 mil": para cifras que no caben enteras. */
export function moneyShort(n: number) {
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")} M`;
  if (Math.abs(n) >= 10_000) return `$${Math.round(n / 1000)} mil`;
  return money(n);
}

// Títulos que no sirven para reconocer a la persona ("Dra. Camila Rojas" → "Camila", "CR").
const HONORIFIC = /^(dr|dra|dres|lic|licda|klgo|klga|ps|psic|nut|mg|sr|sra|srta)\.?$/i;
const nameWords = (name: string) => (name || "").split(/\s+/).filter((w) => w && !HONORIFIC.test(w));

export const initialsOf = (name: string) =>
  (nameWords(name).length ? nameWords(name) : ["S", "N"])
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

/** Primer nombre, sin el título: para mostrar quién lleva a un interesado en poco espacio. */
export const firstNameOf = (name: string) => nameWords(name)[0] ?? name;

export function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/**
 * Las fechas de seguimiento vienen de un campo de fecha y se guardan a medianoche UTC: se leen como
 * el día del calendario que eligió la persona (si no, en Chile "el 12" se vería como "el 11").
 */
export function calendarDay(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Último contacto con la persona: el mensaje o la nota más reciente. */
export function lastTouchAt(lead: Pick<Lead, "messages" | "notes">): string | null {
  let best: string | null = null;
  for (const m of lead.messages) if (!best || m.createdAt > best) best = m.createdAt;
  for (const n of lead.notes) if (!best || n.createdAt > best) best = n.createdAt;
  return best;
}

/** "recién", "hace 25 min", "hace 3 h", "ayer", "hace 4 d", "hace 2 meses". */
export function ago(iso: string, now: Date) {
  const min = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d <= 1) return "ayer";
  if (d < 30) return `hace ${d} d`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `hace ${mo} ${mo === 1 ? "mes" : "meses"}`;
  const y = Math.round(mo / 12);
  return `hace ${y} ${y === 1 ? "año" : "años"}`;
}

const WEEKDAY = new Intl.DateTimeFormat("es-CL", { weekday: "long" });
const SHORT_DATE = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });

export type FollowUpTone = "overdue" | "today" | "soon" | "later";
export type FollowUp = { tone: FollowUpTone; days: number; when: string; date: Date };

/** Cuándo toca el seguimiento, en palabras: "vencido hace 2 d", "hoy", "mañana", "el jueves", "el 12 dic". */
export function followUpOf(lead: Pick<Lead, "followUpDate">, now: Date): FollowUp | null {
  if (!lead.followUpDate) return null;
  const date = calendarDay(lead.followUpDate);
  const days = Math.round((date.getTime() - startOfDay(now).getTime()) / DAY);
  const tone: FollowUpTone = days < 0 ? "overdue" : days === 0 ? "today" : days <= 7 ? "soon" : "later";
  const when =
    days < -1 ? `vencido hace ${-days} d`
    : days === -1 ? "venció ayer"
    : days === 0 ? "hoy"
    : days === 1 ? "mañana"
    : days <= 6 ? `el ${WEEKDAY.format(date)}`
    : `el ${SHORT_DATE.format(date).replace(".", "")}`;
  return { tone, days, when, date };
}

export type NextStepTone = FollowUpTone | "ai" | "none";
export type NextStep = { tone: NextStepTone; label: string; detail?: string };

/** El próximo paso con un interesado: su seguimiento agendado o, si no hay, la sugerencia de la IA. */
export function nextStepOf(lead: Pick<Lead, "followUpDate" | "aiNextAction">, now: Date): NextStep {
  const f = followUpOf(lead, now);
  const ai = lead.aiNextAction?.trim() || undefined;
  if (f) return { tone: f.tone, label: `Seguimiento ${f.when}`, detail: ai };
  if (ai) return { tone: "ai", label: ai };
  return { tone: "none", label: "Sin próximo paso" };
}

// ---------------------------------------------------------------------------
// Filtros rápidos
// ---------------------------------------------------------------------------

export type QuickFilter = "all" | "overdue" | "today" | "stale" | "stalled";

/** Solo los atajos que se usan a diario; el resto (origen, etapa, prioridad…) va en "Filtros". */
export const QUICK_FILTERS: Array<{ key: QuickFilter; label: string; hint: string }> = [
  { key: "all", label: "Todos", hint: "Todos los interesados activos" },
  { key: "overdue", label: "Vencidos", hint: "Seguimiento con la fecha ya pasada" },
  { key: "today", label: "Para hoy", hint: "Seguimiento agendado para hoy" },
  { key: "stale", label: "Sin contacto", hint: "Más de 7 días sin mensajes ni notas" },
  { key: "stalled", label: "Sin avanzar", hint: "Más de 14 días en la misma etapa" },
];

const STALE_DAYS = 7;
/** Como en Seedly ("stale"), pero contado desde que entró a la etapa, no desde el último cambio cualquiera. */
export const STALLED_DAYS = 14;

export function isStale(lead: Lead, now: Date) {
  const touch = lastTouchAt(lead);
  const since = touch ?? lead.createdAt;
  return now.getTime() - new Date(since).getTime() > STALE_DAYS * DAY;
}

/** Cuándo entró a su etapa actual: el último cambio de etapa (o su creación). */
export function stageEnteredAt(lead: Pick<Lead, "activities" | "createdAt">): string {
  let best = lead.createdAt;
  for (const a of lead.activities) if ((a.type === "moved" || a.type === "created") && a.createdAt > best) best = a.createdAt;
  return best;
}

export const daysInStage = (lead: Pick<Lead, "activities" | "createdAt">, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - new Date(stageEnteredAt(lead)).getTime()) / DAY));

export const isStalled = (lead: Pick<Lead, "activities" | "createdAt">, now: Date) => daysInStage(lead, now) > STALLED_DAYS;

export function matchesQuick(lead: Lead, quick: QuickFilter, kind: StageKind, now: Date) {
  if (quick === "all") return true;
  // El resto solo tiene sentido con quien todavía está en el embudo.
  if (kind !== "open") return false;
  if (quick === "stale") return isStale(lead, now);
  if (quick === "stalled") return isStalled(lead, now);
  const f = followUpOf(lead, now);
  if (quick === "today") return f?.tone === "today";
  return f?.tone === "overdue";
}

// ---------------------------------------------------------------------------
// Probabilidad por etapa y pronóstico
// ---------------------------------------------------------------------------

/**
 * Probabilidad de cierre de cada etapa (0-100). Si la etapa no tiene una propia, se estima por su
 * lugar entre las abiertas (de 1 a n): (i / (n + 1)), redondeada a 5. Ganado = 100, Perdido = 0.
 * `columns` deben venir en orden.
 */
export function stageProbabilities(columns: PipelineColumn[]): Map<string, number> {
  const open = columns.filter((c) => stageKindOf(c) === "open");
  const out = new Map<string, number>();
  for (const c of columns) {
    const kind = stageKindOf(c);
    if (typeof c.probability === "number") out.set(c.id, c.probability);
    else if (kind === "won") out.set(c.id, 100);
    else if (kind === "lost") out.set(c.id, 0);
    else out.set(c.id, Math.round(((open.indexOf(c) + 1) / (open.length + 1)) * 20) * 5);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cifras del resumen
// ---------------------------------------------------------------------------

export type LeadStats = {
  total: number;
  open: number;
  wonCount: number;
  lostCount: number;
  conversionRate: number;
  openBudget: number;
  wonBudget: number;
  totalBudget: number;
  newThisWeek: number;
  newPrevWeek: number;
  overdue: number;
  dueToday: number;
  upcoming: number;
  stale: number;
  /** Más de 14 días en la misma etapa. */
  stalled: number;
  /** Pronóstico: valor de lo abierto ponderado por la probabilidad de su etapa. */
  forecast: number;
  byColumn: Record<string, { count: number; budget: number }>;
  byChannel: Record<string, number>;
  /** Interesados nuevos por día, los últimos 14 días (del más antiguo a hoy). */
  spark: number[];
  quickCounts: Record<QuickFilter, number>;
};

export function computeLeadStats(columns: PipelineColumn[], leads: Lead[], now: Date): LeadStats {
  const kindOf = new Map(columns.map((c) => [c.id, stageKindOf(c)]));
  const probability = stageProbabilities(columns);
  const active = leads.filter((l) => !l.archived);
  const today = startOfDay(now).getTime();
  const byColumn: LeadStats["byColumn"] = Object.fromEntries(columns.map((c) => [c.id, { count: 0, budget: 0 }]));
  const byChannel: Record<string, number> = {};
  const spark = new Array<number>(14).fill(0);
  const quickCounts: Record<QuickFilter, number> = { all: 0, overdue: 0, today: 0, stale: 0, stalled: 0 };
  const s = { open: 0, wonCount: 0, lostCount: 0, openBudget: 0, wonBudget: 0, totalBudget: 0, newThisWeek: 0, newPrevWeek: 0, overdue: 0, dueToday: 0, upcoming: 0, forecast: 0 };

  for (const lead of active) {
    const kind = kindOf.get(lead.columnId) ?? "open";
    const budget = lead.estimatedBudget ?? 0;
    s.totalBudget += budget;
    const col = byColumn[lead.columnId];
    if (col) {
      col.count += 1;
      col.budget += budget;
    }
    byChannel[lead.channel] = (byChannel[lead.channel] ?? 0) + 1;
    if (kind === "won") {
      s.wonCount += 1;
      s.wonBudget += budget;
    } else if (kind === "lost") s.lostCount += 1;
    else {
      s.open += 1;
      s.openBudget += budget;
      s.forecast += (budget * (probability.get(lead.columnId) ?? 0)) / 100;
      const f = followUpOf(lead, now);
      if (f?.tone === "overdue") s.overdue += 1;
      else if (f?.tone === "today") s.dueToday += 1;
      else if (f?.tone === "soon") s.upcoming += 1;
    }
    const age = Math.floor((today - startOfDay(new Date(lead.createdAt)).getTime()) / DAY);
    if (age >= 0 && age < 7) s.newThisWeek += 1;
    else if (age >= 7 && age < 14) s.newPrevWeek += 1;
    if (age >= 0 && age < 14) spark[13 - age] += 1;
    for (const q of QUICK_FILTERS) if (matchesQuick(lead, q.key, kind, now)) quickCounts[q.key] += 1;
  }

  const closed = s.wonCount + s.lostCount;
  return {
    ...s,
    total: active.length,
    conversionRate: closed > 0 ? Math.round((s.wonCount / closed) * 100) : 0,
    stale: quickCounts.stale,
    stalled: quickCounts.stalled,
    byColumn,
    byChannel,
    spark,
    quickCounts,
  };
}

/**
 * Cifras de todos los embudos de la sede juntas (para el inicio del CRM): cada embudo se calcula con
 * sus propias etapas y probabilidades, y después se suman.
 */
export function computeAllPipelinesStats(columns: PipelineColumn[], leads: Lead[], now: Date): LeadStats {
  const groups = new Map<string, PipelineColumn[]>();
  for (const c of columns) groups.set(c.pipelineId ?? "", [...(groups.get(c.pipelineId ?? "") ?? []), c]);
  const parts = Array.from(groups.values()).map((cols) => {
    const sorted = [...cols].sort((a, b) => a.position - b.position);
    const ids = new Set(sorted.map((c) => c.id));
    return computeLeadStats(sorted, leads.filter((l) => ids.has(l.columnId)), now);
  });
  if (parts.length === 1) return parts[0];
  const sum = (k: keyof LeadStats) => parts.reduce((a, p) => a + (p[k] as number), 0);
  const total = computeLeadStats([], [], now);
  const keys = ["total", "open", "wonCount", "lostCount", "openBudget", "wonBudget", "totalBudget", "newThisWeek", "newPrevWeek", "overdue", "dueToday", "upcoming", "stale", "stalled", "forecast"] as const;
  for (const k of keys) (total as Record<string, unknown>)[k] = sum(k);
  const closed = total.wonCount + total.lostCount;
  total.conversionRate = closed > 0 ? Math.round((total.wonCount / closed) * 100) : 0;
  for (const p of parts) {
    Object.assign(total.byColumn, p.byColumn);
    for (const [ch, n] of Object.entries(p.byChannel)) total.byChannel[ch] = (total.byChannel[ch] ?? 0) + n;
    p.spark.forEach((n, i) => (total.spark[i] += n));
    for (const q of QUICK_FILTERS) total.quickCounts[q.key] += p.quickCounts[q.key];
  }
  return total;
}

/** Interesados abiertos con seguimiento (vencidos, hoy y los próximos 7 días), del más urgente al más lejano. */
export function upcomingFollowUps(columns: PipelineColumn[], leads: Lead[], now: Date, horizonDays = 7) {
  const kindOf = new Map(columns.map((c) => [c.id, stageKindOf(c)]));
  return leads
    .filter((l) => !l.archived && !l.converted && (kindOf.get(l.columnId) ?? "open") === "open")
    .map((lead) => ({ lead, f: followUpOf(lead, now) }))
    .filter((x): x is { lead: Lead; f: FollowUp } => x.f !== null && x.f.days <= horizonDays)
    .sort((a, b) => a.f.days - b.f.days || (b.lead.estimatedBudget ?? 0) - (a.lead.estimatedBudget ?? 0));
}

/**
 * 1.3 · Reglas puras de los widgets que antes eran «Próximamente» (sin base de datos).
 * Las consultas están en src/server/dashboard/DashboardMetrics.ts; aquí solo se agrupa y se rotula,
 * para poder probarlo con datos semilla (tests/moduleMetrics.test.ts).
 */
import { formatCLP } from "@/lib/format/clp";
import { aeSeverityLabel, AE_SEVERITIES } from "@/lib/quality/adverseEvents";
import { expiryState, stockLevel } from "@/lib/inventory/inventory";
import type { BreakdownItem, ListRow } from "@/lib/dashboard/catalog";

// ---------------------------------------------------------------------------
// NPS por profesional
// ---------------------------------------------------------------------------

/** NPS clásico: % de promotores (9-10) menos % de detractores (0-6), entre -100 y 100. */
export function npsOf(scores: number[]): number | null {
  const valid = scores.filter((s) => Number.isFinite(s) && s >= 0 && s <= 10);
  if (!valid.length) return null;
  const promoters = valid.filter((s) => s >= 9).length;
  const detractors = valid.filter((s) => s <= 6).length;
  return Math.round(((promoters - detractors) / valid.length) * 100);
}

export type NpsRow = { doctorId: string | null; score: number };

/** Una fila por profesional, ordenadas de mayor a menor NPS; las de pocas respuestas lo dicen. */
export function npsByDoctor(rows: NpsRow[], names: Map<string, string>): ListRow[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = r.doctorId ?? "";
    groups.set(k, [...(groups.get(k) ?? []), r.score]);
  }
  return Array.from(groups, ([doctorId, scores]) => ({ doctorId, scores, nps: npsOf(scores) ?? 0 }))
    .sort((a, b) => b.nps - a.nps || b.scores.length - a.scores.length)
    .map((g) => ({
      id: g.doctorId || "sin-profesional",
      primary: g.doctorId ? names.get(g.doctorId) ?? "Profesional" : "Sin profesional",
      secondary: `${g.scores.length} ${g.scores.length === 1 ? "respuesta" : "respuestas"}${g.scores.length < 5 ? " · pocas para concluir" : ""}`,
      meta: `NPS ${g.nps}`,
      status: g.nps >= 50 ? { label: "Muy bien", tone: "ok" as const } : g.nps >= 0 ? { label: "Bien", tone: "info" as const } : { label: "A mejorar", tone: "err" as const },
    }));
}

// ---------------------------------------------------------------------------
// Consentimientos
// ---------------------------------------------------------------------------

export type ConsentRow = { status: string; expiresAt: Date };

/** Firmados, pendientes (aún vigentes), vencidos sin firmar y anulados. */
export function consentBreakdown(rows: ConsentRow[], now: Date): BreakdownItem[] {
  const c = { SIGNED: 0, PENDING: 0, EXPIRED: 0, CANCELLED: 0 };
  for (const r of rows) {
    if (r.status === "SIGNED") c.SIGNED++;
    else if (r.status === "CANCELLED") c.CANCELLED++;
    else if (r.expiresAt <= now) c.EXPIRED++;
    else c.PENDING++;
  }
  return [
    { label: "Firmados", value: c.SIGNED, color: "#1d9aa6" },
    { label: "Pendientes", value: c.PENDING, color: "#e8a020" },
    { label: "Vencidos sin firmar", value: c.EXPIRED, color: "#e5484d" },
    { label: "Anulados", value: c.CANCELLED, color: "#c3ced6" },
  ];
}

// ---------------------------------------------------------------------------
// Arqueo por caja y turno
// ---------------------------------------------------------------------------

export type ClosedShift = {
  id: string;
  registerName: string;
  holderName: string;
  closedAt: Date;
  expectedTotal: number | null;
  countedTotal: number | null;
  difference: number | null;
  /** CashShift.counts: [{ method, expected, counted, difference }] (más billetes y monedas). */
  counts: unknown;
};

/** Medios de pago con diferencia en el arqueo guardado. */
export function methodsWithDifference(counts: unknown): string[] {
  const list = Array.isArray(counts) ? counts : counts && typeof counts === "object" && Array.isArray((counts as { methods?: unknown }).methods) ? (counts as { methods: unknown[] }).methods : [];
  return list
    .filter((x): x is { method: string; difference: number } => Boolean(x) && typeof x === "object" && typeof (x as { method?: unknown }).method === "string" && typeof (x as { difference?: unknown }).difference === "number")
    .filter((x) => x.difference !== 0)
    .map((x) => x.method);
}

const METHOD_NAME: Record<string, string> = { CASH: "efectivo", DEBIT: "débito", CREDIT: "crédito", TRANSFER: "transferencia", BONO: "bono", OTHER: "otro" };

export function shiftRows(shifts: ClosedShift[], formatDate: (d: Date) => string): ListRow[] {
  return [...shifts]
    .sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime())
    .map((s) => {
      const diff = s.difference ?? 0;
      const methods = methodsWithDifference(s.counts).map((m) => METHOD_NAME[m] ?? m.toLowerCase());
      return {
        id: s.id,
        primary: `${s.registerName} · ${s.holderName}`,
        secondary: `${formatDate(s.closedAt)} · contado ${formatCLP(s.countedTotal ?? 0)} de ${formatCLP(s.expectedTotal ?? 0)}${methods.length ? ` · diferencia en ${methods.join(", ")}` : ""}`,
        meta: diff === 0 ? "Cuadró" : `${diff > 0 ? "Sobran" : "Faltan"} ${formatCLP(Math.abs(diff))}`,
        status: diff === 0 ? { label: "Cuadrada", tone: "ok" as const } : { label: "Con diferencia", tone: diff < 0 ? ("err" as const) : ("warn" as const) },
      };
    });
}

// ---------------------------------------------------------------------------
// Stock e inventario
// ---------------------------------------------------------------------------

export type StockProduct = { id: string; name: string; unit: string; minStock: number; stocks: Array<{ quantity: number; expiresAt: Date | null }> };

/** Productos agotados, bajo el mínimo o con lotes vencidos o por vencer; lo más urgente primero. */
export function stockAlertRows(products: StockProduct[], today: Date): ListRow[] {
  const rank = { out: 0, expired: 1, low: 2, soon: 3 } as const;
  const rows: Array<ListRow & { rank: number }> = [];
  for (const p of products) {
    const total = p.stocks.reduce((a, s) => a + s.quantity, 0);
    const level = stockLevel(total, p.minStock);
    const states = p.stocks.filter((s) => s.quantity > 0).map((s) => expiryState(s.expiresAt, today));
    const expired = states.includes("expired");
    const soon = states.includes("soon");
    const kind = level === "out" ? "out" : expired ? "expired" : level === "low" ? "low" : soon ? "soon" : null;
    if (!kind) continue;
    const status =
      kind === "out"
        ? { label: "Agotado", tone: "err" as const }
        : kind === "expired"
          ? { label: "Lote vencido", tone: "err" as const }
          : kind === "low"
            ? { label: "Bajo el mínimo", tone: "warn" as const }
            : { label: "Vence pronto", tone: "warn" as const };
    rows.push({ id: p.id, primary: p.name, secondary: `Mínimo ${p.minStock} ${p.unit}`, meta: `${total} ${p.unit}`, status, rank: rank[kind] });
  }
  return rows.sort((a, b) => a.rank - b.rank || a.primary.localeCompare(b.primary, "es")).map((row) => ({ id: row.id, primary: row.primary, secondary: row.secondary, meta: row.meta, status: row.status }));
}

// ---------------------------------------------------------------------------
// Laboratorio, eventos adversos y automatizaciones
// ---------------------------------------------------------------------------

const EXAM_STATUS: Array<{ key: string; label: string; color: string }> = [
  { key: "REQUESTED", label: "Solicitadas", color: "#e8a020" },
  { key: "SENT", label: "Enviadas al laboratorio", color: "#2a78d6" },
  { key: "RESULT_RECEIVED", label: "Con resultado sin revisar", color: "#50c9d5" },
  { key: "REVIEWED", label: "Revisadas", color: "#1e737b" },
  { key: "CANCELLED", label: "Anuladas", color: "#c3ced6" },
];

export function examBreakdown(statuses: string[]): BreakdownItem[] {
  return EXAM_STATUS.map((s) => ({ label: s.label, color: s.color, value: statuses.filter((x) => x === s.key).length }));
}

const SEVERITY_COLOR: Record<string, string> = { SIN_DANO: "#c3ced6", LEVE: "#50c9d5", MODERADO: "#e8a020", GRAVE: "#e5484d", CENTINELA: "#8e1b1f" };

export function adverseBreakdown(severities: string[]): BreakdownItem[] {
  return AE_SEVERITIES.map((s) => ({ label: aeSeverityLabel(s.key), color: SEVERITY_COLOR[s.key], value: severities.filter((x) => x === s.key).length }));
}

/** Ejecuciones de las reglas de citas (AutomationRun) y de los flujos del CRM (CrmFlowRun), por resultado. */
export function automationBreakdown(appointmentRuns: string[], flowRuns: string[]): BreakdownItem[] {
  const ok = appointmentRuns.filter((s) => s === "DONE").length + flowRuns.filter((s) => s === "done").length;
  const skipped = appointmentRuns.filter((s) => s === "SKIPPED").length;
  const failed = appointmentRuns.filter((s) => s === "FAILED").length + flowRuns.filter((s) => s === "failed" || s === "error").length;
  const running = appointmentRuns.filter((s) => s === "RUNNING").length + flowRuns.filter((s) => s === "running" || s === "waiting").length;
  return [
    { label: "Completadas", value: ok, color: "#1d9aa6" },
    { label: "En curso o esperando", value: running, color: "#50c9d5" },
    { label: "Omitidas", value: skipped, color: "#c3ced6" },
    { label: "Con fallo", value: failed, color: "#e5484d" },
  ];
}

/** Suma por nombre (centros de costo, convenios); lo sin nombre va a `fallback`. */
export function sumByName<T>(rows: T[], name: (r: T) => string | null | undefined, amount: (r: T) => number, fallback: string): BreakdownItem[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const k = name(r)?.trim() || fallback;
    map.set(k, (map.get(k) ?? 0) + amount(r));
  }
  return Array.from(map, ([label, value]) => ({ label, value }));
}

// ---------------------------------------------------------------------------
// Tiempo de respuesta
// ---------------------------------------------------------------------------

export type ThreadMessage = { threadId: string; at: Date; direction: "INBOUND" | "OUTBOUND" };

/**
 * Minutos entre el primer mensaje entrante sin responder y la primera respuesta del equipo, por cada vez que
 * alguien escribe. Una respuesta se atribuye al mensaje entrante más antiguo que esperaba.
 */
export function responseTimes(messages: ThreadMessage[]): Array<{ at: Date; minutes: number }> {
  const byThread = new Map<string, ThreadMessage[]>();
  for (const m of messages) byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
  const out: Array<{ at: Date; minutes: number }> = [];
  for (const list of Array.from(byThread.values())) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime());
    let waitingSince: Date | null = null;
    for (const m of list) {
      if (m.direction === "INBOUND") waitingSince ??= m.at;
      else if (waitingSince) {
        out.push({ at: m.at, minutes: Math.max(0, Math.round((m.at.getTime() - waitingSince.getTime()) / 60_000)) });
        waitingSince = null;
      }
    }
  }
  return out;
}

/** 3 · Pagos en línea del periodo por resultado (aprobados, con devolución, pendientes, rechazados o vencidos). */
export function onlinePaymentBreakdown(statuses: string[]): BreakdownItem[] {
  const count = (keys: string[]) => statuses.filter((s) => keys.includes(s)).length;
  return [
    { label: "Aprobados", color: "#50c9d5", value: count(["APPROVED"]) },
    { label: "Con devolución", color: "#e8a020", value: count(["REFUNDED", "PARTIALLY_REFUNDED"]) },
    { label: "Pendientes", color: "#c3ced6", value: count(["PENDING"]) },
    { label: "Rechazados o vencidos", color: "#e5484d", value: count(["REJECTED", "CANCELLED", "EXPIRED"]) },
  ];
}

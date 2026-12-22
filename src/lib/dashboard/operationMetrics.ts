/**
 * Rediseño fase 2 · Reglas puras de los widgets de insumos, equipos, eventos, sala kine y sucursales (sin base).
 * Las consultas están en src/server/dashboard/operationMetrics.ts; se prueban en tests/operationMetrics.test.ts.
 */
import { addDaysToDateString, chileDateString, formatChileTime } from "@/lib/chileTime";
import type { BreakdownItem, ListRow } from "@/lib/dashboard/catalog";
import { nextOccurrences, type EventRule } from "@/lib/events/recurrence";
import { formatCLP } from "@/lib/format/clp";
import { expiryState, stockLevel } from "@/lib/inventory/inventory";
import type { MaintenanceState } from "@/lib/resources/maintenance";
import { laneOf, sessionTiming } from "@/lib/sala-kine/salaKine";

const DAY = 86_400_000;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
/** «24 dic», en hora de Chile. */
const dayMonth = (d: Date) => {
  const [, m, day] = chileDateString(d).split("-").map(Number);
  return `${day} ${MONTHS[m - 1]}`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// Insumos que se acaban
// ---------------------------------------------------------------------------

/** Cuánto hacia atrás se mira el consumo, y desde cuántos días de historia se atreve a estimar. */
export const USAGE_DAYS = 90;
export const USAGE_MIN_DAYS = 14;
/** Con menos de estos días por delante, el insumo entra a la lista aunque no esté bajo el mínimo. */
export const RUNNING_OUT_DAYS = 14;

export type SupplyProduct = { id: string; name: string; unit: string; minStock: number; createdAt: Date; stocks: Array<{ quantity: number; expiresAt: Date | null }> };
export type SupplyUse = { productId: string; kind: string; quantity: number };

/** Lo consumido: salidas y lo que faltó en los conteos. Un traslado entre bodegas no es consumo. */
export function usedUnits(moves: SupplyUse[]): Map<string, number> {
  const used = new Map<string, number>();
  for (const m of moves) {
    if (m.kind !== "OUT" && !(m.kind === "ADJUST" && m.quantity < 0)) continue;
    used.set(m.productId, (used.get(m.productId) ?? 0) + Math.abs(m.quantity));
  }
  return used;
}

/** Días que alcanza el stock al ritmo de los últimos meses; null si no hay consumo o muy poca historia. */
export function daysLeft(total: number, used: number, createdAt: Date, now: Date): number | null {
  const seen = Math.min(USAGE_DAYS, Math.floor((now.getTime() - createdAt.getTime()) / DAY));
  if (used <= 0 || seen < USAGE_MIN_DAYS) return null;
  return Math.floor(Math.max(0, total) / (used / seen));
}

export function runningOutRows(products: SupplyProduct[], moves: SupplyUse[], now: Date): ListRow[] {
  const used = usedUnits(moves);
  return products
    .flatMap((p) => {
      // Un lote vencido no se puede usar: no cuenta como stock.
      const total = p.stocks.reduce((a, s) => a + (expiryState(s.expiresAt, now) === "expired" ? 0 : s.quantity), 0);
      const level = stockLevel(total, p.minStock);
      const left = daysLeft(total, used.get(p.id) ?? 0, p.createdAt, now);
      if (level === "ok" && (left === null || left > RUNNING_OUT_DAYS)) return [];
      const row: ListRow = {
        id: p.id,
        primary: p.name,
        secondary: level === "out" ? "No queda nada" : left === null ? "Todavía no hay consumo para calcular los días" : left < 1 ? "Se acaba hoy" : `Alcanza para unos ${plural(left, "día", "días")}`,
        meta: `${total} ${p.unit}`,
        status: level === "out" ? { label: "Agotado", tone: "err" } : left !== null && left <= 7 ? { label: "Pide ya", tone: "err" } : { label: "Se acaba", tone: "warn" },
      };
      return [{ row, order: level === "out" ? -1 : left ?? RUNNING_OUT_DAYS + 1 }];
    })
    .sort((a, b) => a.order - b.order || a.row.primary.localeCompare(b.row.primary, "es"))
    .map((x) => x.row);
}

// ---------------------------------------------------------------------------
// Semáforo de equipos
// ---------------------------------------------------------------------------

export function equipmentBreakdown(states: Array<MaintenanceState | null>): BreakdownItem[] {
  const count = (s: MaintenanceState) => states.filter((x) => x === s).length;
  return [
    { label: "Al día", value: count("ok"), color: "#1d9aa6" },
    { label: "Por vencer", value: count("soon"), color: "#e8a020" },
    { label: "Vencidos", value: count("overdue"), color: "#e5484d" },
  ];
}

// ---------------------------------------------------------------------------
// Próximos eventos
// ---------------------------------------------------------------------------

export const EVENTS_AHEAD_DAYS = 30;

export type EventForList = EventRule & { id: string; title: string; capacity: number | null };
export type EventRegistration = { eventId: string; occurrenceAt: Date; status: string };

export function upcomingEventRows(events: EventForList[], registrations: EventRegistration[], now: Date): ListRow[] {
  const until = now.getTime() + EVENTS_AHEAD_DAYS * DAY;
  return events
    .flatMap((e) => {
      const mine = registrations.filter((r) => r.eventId === e.id);
      // La última vez que se hizo, cuántos llegaron de los que estaban inscritos.
      const past = mine.filter((r) => r.occurrenceAt < now && (r.status === "ATTENDED" || r.status === "NO_SHOW"));
      const lastAt = past.length ? Math.max(...past.map((r) => r.occurrenceAt.getTime())) : null;
      const last = past.filter((r) => r.occurrenceAt.getTime() === lastAt);
      const before = last.length ? `la última vez llegaron ${last.filter((r) => r.status === "ATTENDED").length} de ${last.length}` : null;
      return nextOccurrences(e, now, 8)
        .filter((o) => o.startAt.getTime() < until)
        .map((o) => {
          const here = mine.filter((r) => r.occurrenceAt.getTime() === o.startAt.getTime());
          const taken = here.filter((r) => r.status === "REGISTERED" || r.status === "ATTENDED").length;
          const waiting = here.filter((r) => r.status === "WAITLIST").length;
          const free = e.capacity === null ? null : Math.max(0, e.capacity - taken);
          const row: ListRow = {
            id: `${e.id}-${o.startAt.toISOString()}`,
            primary: e.title,
            secondary: [formatChileTime(o.startAt), e.capacity === null ? plural(taken, "inscrito", "inscritos") : `${taken} de ${plural(e.capacity, "cupo", "cupos")}`, waiting ? `${waiting} en espera` : null, before].filter(Boolean).join(" · "),
            meta: dayMonth(o.startAt),
            status: free === null ? undefined : free === 0 ? { label: "Lleno", tone: "ok" } : { label: free === 1 ? "Queda 1" : `Quedan ${free}`, tone: taken === 0 ? "warn" : "info" },
          };
          return { at: o.startAt.getTime(), row };
        });
    })
    .sort((a, b) => a.at - b.at)
    .map((x) => x.row);
}

// ---------------------------------------------------------------------------
// Sala kine ahora
// ---------------------------------------------------------------------------

export type KineAppointment = { id: string; doctorId: string; status: string; arrivedAt: Date | null; startAt: Date; endAt: Date; patient: string; doctor: string; box: string };

/** Primero lo que quedó sin cerrar, después quienes están en sala y al final quienes faltan por llegar. */
export function kineRoomRows(appointments: KineAppointment[], now: Date): { inRoom: number; rows: ListRow[] } {
  const list = appointments.flatMap((a) => {
    const lane = laneOf({ status: a.status, arrivedAt: a.arrivedAt?.toISOString() ?? null });
    if (lane !== "sala" && lane !== "llegar") return [];
    const timing = sessionTiming({ doctorId: a.doctorId, status: a.status, arrivedAt: a.arrivedAt?.toISOString() ?? null, startAt: a.startAt.toISOString(), endAt: a.endAt.toISOString() }, now);
    const late = lane === "llegar" && a.startAt < now;
    const status: ListRow["status"] =
      timing?.kind === "unclosed"
        ? { label: "Sin cerrar", tone: "err" }
        : timing?.kind === "in_session"
          ? { label: `En sesión · quedan ${timing.minsLeft} min`, tone: "ok" }
          : timing?.kind === "waiting"
            ? { label: `Espera hace ${timing.mins} min`, tone: "info" }
            : late
              ? { label: "No ha llegado", tone: "warn" }
              : { label: "Por llegar", tone: "off" };
    const order = timing?.kind === "unclosed" ? 0 : lane === "sala" ? 1 : 2;
    return [{ order, at: a.startAt.getTime(), inRoom: lane === "sala" && timing?.kind !== "unclosed", row: { id: a.id, primary: a.patient, secondary: [a.doctor, a.box].filter(Boolean).join(" · "), meta: formatChileTime(a.startAt), status } as ListRow }];
  });
  list.sort((a, b) => a.order - b.order || a.at - b.at);
  return { inRoom: list.filter((x) => x.inRoom).length, rows: list.map((x) => x.row) };
}

// ---------------------------------------------------------------------------
// Pacientes sin próxima sesión
// ---------------------------------------------------------------------------

export type PlanWithoutNext = { patientId: string; patient: string; phone: string | null; plan: string; lastAt: Date | null };

/** Una fila por paciente; quienes llevan más tiempo sin venir van primero y los que nunca empezaron, al final. */
export function withoutNextRows(plans: PlanWithoutNext[], now: Date): ListRow[] {
  const byPatient = new Map<string, PlanWithoutNext>();
  for (const p of plans) {
    const seen = byPatient.get(p.patientId);
    if (!seen || (p.lastAt?.getTime() ?? 0) > (seen.lastAt?.getTime() ?? 0)) byPatient.set(p.patientId, p);
  }
  const today = Date.parse(chileDateString(now));
  return Array.from(byPatient.values())
    .sort((a, b) => (a.lastAt?.getTime() ?? Infinity) - (b.lastAt?.getTime() ?? Infinity) || a.patient.localeCompare(b.patient, "es"))
    .map((p) => {
      const days = p.lastAt ? Math.max(0, Math.round((today - Date.parse(chileDateString(p.lastAt))) / DAY)) : null;
      return {
        id: p.patientId,
        primary: p.patient,
        secondary: [p.plan, p.phone ?? "sin teléfono"].join(" · "),
        status: days === null ? { label: "No ha empezado", tone: "info" } : { label: days === 0 ? "Vino hoy" : `Hace ${plural(days, "día", "días")}`, tone: days > 14 ? "err" : days > 7 ? "warn" : "info" },
      };
    });
}

/** Desde cuándo un plan se da por abandonado y deja de aparecer (medio año sin sesiones). */
export const forgottenSince = (now: Date) => addDaysToDateString(chileDateString(now), -180);

// ---------------------------------------------------------------------------
// Comparación de sucursales
// ---------------------------------------------------------------------------

export type BranchFigures = { id: string; name: string; income: number; previousIncome: number; occupancy: number | null };

export function branchRows(branches: BranchFigures[]): ListRow[] {
  return [...branches]
    .sort((a, b) => b.income - a.income)
    .map((b) => {
      const change = b.previousIncome > 0 ? Math.round(((b.income - b.previousIncome) / b.previousIncome) * 100) : null;
      return {
        id: b.id,
        primary: b.name,
        secondary: `${formatCLP(b.income)} · ${b.occupancy === null ? "sin boxes para medir ocupación" : `${b.occupancy} % de ocupación`}`,
        status: change === null ? undefined : change > 0 ? { label: `Sube ${change} %`, tone: "ok" } : change < 0 ? { label: `Baja ${-change} %`, tone: "err" } : { label: "Igual", tone: "info" },
      };
    });
}

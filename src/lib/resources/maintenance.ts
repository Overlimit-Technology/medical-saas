import { addDaysToDateString, chileDateString } from "@/lib/chileTime";

/** F-029 · Mantención de equipos (reglas puras). */

export const MAINTENANCE_KINDS = [
  { key: "PREVENTIVA", label: "Preventiva" },
  { key: "CORRECTIVA", label: "Correctiva (reparación)" },
  { key: "CALIBRACION", label: "Calibración" },
] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number]["key"];
export const maintenanceKindLabel = (k: string) => MAINTENANCE_KINDS.find((x) => x.key === k)?.label ?? k;

/** Días antes de la fecha en que el semáforo pasa a «por vencer». */
export const MAINTENANCE_NOTICE_DAYS = 30;
/** Días antes en que se crea la tarea: con un mes de anticipación sería ruido. */
export const MAINTENANCE_TASK_DAYS = 7;

/**
 * Próxima mantención: la última preventiva o calibración más el intervalo; si nunca se ha hecho, se cuenta desde
 * que el equipo se registró. Una reparación (correctiva) no reinicia el plazo. null si no tiene intervalo.
 */
export function nextMaintenanceDate(input: { everyDays: number | null | undefined; lastScheduled: Date | null | undefined; createdAt: Date }): string | null {
  if (!input.everyDays || input.everyDays <= 0) return null;
  return addDaysToDateString(chileDateString(input.lastScheduled ?? input.createdAt), input.everyDays);
}

export type MaintenanceState = "ok" | "soon" | "overdue";

export function maintenanceState(due: string | null, today: string): MaintenanceState | null {
  if (!due) return null;
  if (due < today) return "overdue";
  if (due <= addDaysToDateString(today, MAINTENANCE_NOTICE_DAYS)) return "soon";
  return "ok";
}

/** Solo las preventivas y calibraciones cuentan para el plazo. */
export const countsForSchedule = (kind: string) => kind === "PREVENTIVA" || kind === "CALIBRACION";

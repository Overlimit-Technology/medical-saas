/**
 * Una cita se llama igual en todas las pantallas. Primero manda cómo terminó; si la persona ya llegó, en qué momento va:
 * en sala de espera, le toca pasar o en atención.
 */
export type VisitTone = "neutral" | "accent" | "success" | "warning" | "danger";
type At = string | Date | null | undefined;
export type VisitLike = { status: string; arrivedAt?: At; calledAt?: At; inAttentionAt?: At };

export const VISIT_LABEL = {
  SCHEDULED: "Por confirmar",
  CONFIRMED: "Confirmada",
  WAITING: "En sala de espera",
  CALLED: "Le toca pasar",
  IN_ATTENTION: "En atención",
  COMPLETED: "Atendida",
  NO_SHOW: "No vino",
  CANCELLED: "Cancelada",
} as const;
export type VisitStage = keyof typeof VISIT_LABEL;

export const VISIT_TONE: Record<VisitStage, VisitTone> = {
  SCHEDULED: "warning",
  CONFIRMED: "success",
  WAITING: "accent",
  CALLED: "accent",
  IN_ATTENTION: "accent",
  COMPLETED: "neutral",
  NO_SHOW: "danger",
  CANCELLED: "neutral",
};

export function visitStage(a: VisitLike): VisitStage {
  if (a.status === "COMPLETED" || a.status === "NO_SHOW" || a.status === "CANCELLED") return a.status;
  if (a.inAttentionAt) return "IN_ATTENTION";
  if (a.calledAt) return "CALLED";
  if (a.arrivedAt) return "WAITING";
  return a.status === "CONFIRMED" ? "CONFIRMED" : "SCHEDULED";
}

/** Solo el estado guardado, para listas donde no importa si ya llegó. */
export const statusLabel = (status: string): string => (status in VISIT_LABEL ? VISIT_LABEL[status as VisitStage] : status);

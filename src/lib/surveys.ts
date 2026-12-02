/**
 * Encuesta de satisfacción: reglas puras (sin base de datos) que usan el servicio, la pantalla y los tests.
 */

export const SURVEY_DAYS_VALID = 14;
/** Una atención que terminó hace más de esto ya no recibe la encuesta por correo. */
export const SURVEY_SEND_WINDOW_HOURS = 36;
/** Nota igual o menor a esta crea "Llamar a paciente insatisfecho". */
export const SURVEY_LOW_SCORE = 2;
export const SURVEY_COMMENT_MAX = 1000;

export const SCORE_LABELS: Record<number, string> = {
  1: "Muy mala",
  2: "Mala",
  3: "Regular",
  4: "Buena",
  5: "Excelente",
};

export type SurveyState = "open" | "responded" | "expired";

export function surveyState(s: { respondedAt: Date | null; expiresAt: Date }, now: Date): SurveyState {
  if (s.respondedAt) return "responded";
  return s.expiresAt.getTime() <= now.getTime() ? "expired" : "open";
}

export function isValidScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

/** Limpia el comentario: sin espacios de más, con tope de largo, vacío = null. */
export function cleanComment(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, SURVEY_COMMENT_MAX);
  return text.length ? text : null;
}

export type SurveyStats = {
  sent: number;
  responded: number;
  /** Porcentaje entero de respuesta (0 si no se envió ninguna). */
  responseRate: number;
  /** Promedio con un decimal, o null sin respuestas. */
  average: number | null;
  /** Cantidad por nota, de 1 a 5. */
  distribution: [number, number, number, number, number];
  /** % de notas 4 y 5 sobre las respuestas. */
  satisfiedRate: number | null;
};

export function computeStats(rows: { score: number | null; respondedAt: Date | null }[]): SurveyStats {
  const distribution: SurveyStats["distribution"] = [0, 0, 0, 0, 0];
  let sum = 0;
  let responded = 0;
  for (const r of rows) {
    if (!r.respondedAt || !isValidScore(r.score)) continue;
    distribution[r.score - 1] += 1;
    sum += r.score;
    responded += 1;
  }
  const sent = rows.length;
  return {
    sent,
    responded,
    responseRate: sent ? Math.round((responded / sent) * 100) : 0,
    average: responded ? Math.round((sum / responded) * 10) / 10 : null,
    distribution,
    satisfiedRate: responded ? Math.round(((distribution[3] + distribution[4]) / responded) * 100) : null,
  };
}

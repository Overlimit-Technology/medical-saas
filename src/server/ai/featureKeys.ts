// Funciones de IA que se miden por separado en el consumo (AiUsageLog.feature).
// Es texto en la base para poder sumar funciones sin migracion: agrega aqui la clave y su etiqueta.

export const AI_FEATURE_KEYS = [
  "BOOKING_ASSISTANT",
  "SUGGEST_REPLY",
  "INBOX_ASSISTANT",
  "SCORE_LEAD",
  "EVOLUTION_DRAFT",
  "VOICE_DRAFT",
  "OTHER",
] as const;

export type AiFeatureKey = (typeof AI_FEATURE_KEYS)[number];

export const AI_FEATURE_LABELS: Record<AiFeatureKey, string> = {
  BOOKING_ASSISTANT: "Asistente de agenda y reservas",
  SUGGEST_REPLY: "Bandeja CRM: respuestas sugeridas",
  INBOX_ASSISTANT: "Bandeja CRM: asistente e insights",
  SCORE_LEAD: "Puntaje de interesados",
  EVOLUTION_DRAFT: "Fichas clínicas: borrador de evolución",
  VOICE_DRAFT: "Fichas clínicas: dictado por voz",
  OTHER: "Otros",
};

export function aiFeatureLabel(feature: string): string {
  return (AI_FEATURE_LABELS as Record<string, string>)[feature] ?? feature;
}

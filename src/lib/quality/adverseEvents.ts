/**
 * GC06 · Registro de eventos adversos (catálogo y reglas puras, sin base).
 *
 * Sigue la lógica de la notificación de eventos adversos de la acreditación en salud (Superintendencia de Salud):
 * cualquiera del equipo notifica, Administración analiza y cierra con medidas. Los eventos centinela (daño grave o
 * muerte inesperada) exigen análisis y avisan de inmediato a Administración.
 */

export const AE_CATEGORIES = [
  { key: "CAIDA", label: "Caída del paciente" },
  { key: "MEDICACION", label: "Error de medicación" },
  { key: "PROCEDIMIENTO", label: "Complicación de un procedimiento" },
  { key: "INFECCION", label: "Infección asociada a la atención" },
  { key: "IDENTIFICACION", label: "Error de identificación del paciente" },
  { key: "EQUIPO", label: "Falla de un equipo o insumo" },
  { key: "QUEMADURA", label: "Quemadura o lesión de la piel" },
  { key: "REACCION", label: "Reacción adversa (alergia, medicamento)" },
  { key: "OTRO", label: "Otro" },
] as const;
export type AeCategory = (typeof AE_CATEGORIES)[number]["key"];

export const AE_SEVERITIES = [
  { key: "SIN_DANO", label: "Incidente sin daño", hint: "Ocurrió, pero no alcanzó al paciente o no le causó daño." },
  { key: "LEVE", label: "Leve", hint: "Daño menor, sin tratamiento adicional o con uno simple." },
  { key: "MODERADO", label: "Moderado", hint: "Necesitó tratamiento o prolongó la atención." },
  { key: "GRAVE", label: "Grave", hint: "Daño importante o permanente." },
  { key: "CENTINELA", label: "Centinela", hint: "Muerte o daño grave inesperado: se analiza siempre y de inmediato." },
] as const;
export type AeSeverity = (typeof AE_SEVERITIES)[number]["key"];

export const AE_STATUSES = [
  { key: "REPORTADO", label: "Por revisar" },
  { key: "EN_ANALISIS", label: "En análisis" },
  { key: "CERRADO", label: "Cerrado" },
] as const;
export type AeStatus = (typeof AE_STATUSES)[number]["key"];

export const aeCategoryLabel = (key: string) => AE_CATEGORIES.find((c) => c.key === key)?.label ?? key;
export const aeSeverityLabel = (key: string) => AE_SEVERITIES.find((c) => c.key === key)?.label ?? key;
export const aeStatusLabel = (key: string) => AE_STATUSES.find((c) => c.key === key)?.label ?? key;

/** Avisa de inmediato a Administración. */
export const isUrgentSeverity = (s: string) => s === "GRAVE" || s === "CENTINELA";

/** ¿Se puede cerrar? Un centinela o un grave exige análisis y medidas escritos. */
export function closeProblem(input: { severity: string; analysis?: string | null; correctiveActions?: string | null }): string | null {
  if (!isUrgentSeverity(input.severity)) return null;
  if (!input.analysis?.trim()) return "Para cerrar un incidente grave o centinela, escribe el análisis de causas.";
  if (!input.correctiveActions?.trim()) return "Para cerrar un incidente grave o centinela, escribe las medidas para que no se repita.";
  return null;
}

/** Transiciones permitidas: se puede reabrir un cerrado (queda en el historial). */
export function canMove(from: string, to: string) {
  if (from === to) return false;
  if (to === "REPORTADO") return false;
  return ["REPORTADO", "EN_ANALISIS", "CERRADO"].includes(from) && ["EN_ANALISIS", "CERRADO"].includes(to);
}

export type AeSummaryRow = { severity: string; category: string; status: string; occurredAt: Date };

/** Resumen del período para la pantalla y el informe: por gravedad, por tipo y abiertos. */
export function summarizeEvents(rows: AeSummaryRow[]) {
  const bySeverity = Object.fromEntries(AE_SEVERITIES.map((s) => [s.key, 0])) as Record<AeSeverity, number>;
  const byCategory: Record<string, number> = {};
  let open = 0;
  for (const r of rows) {
    if (r.severity in bySeverity) bySeverity[r.severity as AeSeverity]++;
    byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
    if (r.status !== "CERRADO") open++;
  }
  return { total: rows.length, open, bySeverity, byCategory };
}

/** Qué es, en palabras simples. Se muestra en Configuración y en la pantalla cuando está apagado. */
export const INCIDENTS_ABOUT =
  "Aquí tu equipo anota cuando algo sale mal con un paciente: una caída, una quemadura, un remedio equivocado. Sirve para que no se repita, para respaldarte ante un reclamo y para la acreditación en salud. Si tu clínica no se acredita, puedes dejarlo apagado.";

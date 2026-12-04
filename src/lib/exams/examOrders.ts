/**
 * GC04 · Reglas de las órdenes de examen, sin base de datos: cambios de estado, avance de resultados parciales,
 * valores del resultado (con la marca de fuera de rango puesta a mano) y revisión del PDF.
 */

export type ExamOrderStatusValue = "REQUESTED" | "SENT" | "RESULT_RECEIVED" | "REVIEWED" | "CANCELLED";
export type ExamEvent = "SEND" | "RESULT" | "REVIEW" | "CANCEL";

export class ExamRuleError extends Error {}

export const EXAM_STATUS_LABEL: Record<ExamOrderStatusValue, string> = {
  REQUESTED: "Solicitada",
  SENT: "Enviada",
  RESULT_RECEIVED: "Resultado recibido",
  REVIEWED: "Revisada",
  CANCELLED: "Anulada",
};

/**
 * Siguiente estado. Enviar (al laboratorio o al paciente) se puede repetir mientras no haya resultado. Un resultado
 * nuevo (también uno parcial que llega después de revisar) deja la orden en «resultado recibido» para revisarla otra
 * vez. Solo se revisa con un resultado, y solo se anula lo que no tiene resultados.
 */
export function nextExamStatus(current: ExamOrderStatusValue, event: ExamEvent): ExamOrderStatusValue {
  if (current === "CANCELLED") throw new ExamRuleError("La orden está anulada.");
  switch (event) {
    case "SEND":
      if (current === "REQUESTED" || current === "SENT") return "SENT";
      throw new ExamRuleError("La orden ya tiene resultado.");
    case "RESULT":
      return "RESULT_RECEIVED";
    case "REVIEW":
      if (current === "RESULT_RECEIVED") return "REVIEWED";
      throw new ExamRuleError(current === "REVIEWED" ? "La orden ya está revisada." : "Todavía no hay un resultado para revisar.");
    case "CANCEL":
      if (current === "REQUESTED" || current === "SENT") return "CANCELLED";
      throw new ExamRuleError("No se puede anular una orden con resultados.");
  }
}

/** Avance de los resultados: cuántos exámenes tienen resultado y si es parcial. */
export function resultProgress(items: Array<{ resultedAt: Date | string | null }>) {
  const total = items.length;
  const done = items.filter((i) => Boolean(i.resultedAt)).length;
  return { done, total, partial: done > 0 && done < total, complete: total > 0 && done === total };
}

export type ResultFlag = "HIGH" | "LOW" | "ABNORMAL";
export type ResultValue = { name: string; value: string; unit: string | null; range: string | null; flag: ResultFlag | null };

export const MAX_RESULT_VALUES = 80;

/** Limpia los valores escritos a mano. La marca de fuera de rango la pone quien los escribe (no se calcula). */
export function parseResultValues(raw: unknown): ResultValue[] {
  if (raw === null || raw === undefined) return [];
  if (!Array.isArray(raw)) throw new ExamRuleError("Los valores del resultado no son válidos.");
  if (raw.length > MAX_RESULT_VALUES) throw new ExamRuleError("Demasiados valores en un resultado.");
  const out: ResultValue[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") throw new ExamRuleError("Los valores del resultado no son válidos.");
    const r = row as Record<string, unknown>;
    const name = String(r.name ?? "")
      .trim()
      .slice(0, 120);
    const value = String(r.value ?? "")
      .trim()
      .slice(0, 120);
    if (!name && !value) continue;
    if (!name) throw new ExamRuleError("Cada valor necesita el nombre del parámetro.");
    if (!value) throw new ExamRuleError(`Falta el valor de «${name}».`);
    const flag = r.flag === "HIGH" || r.flag === "LOW" || r.flag === "ABNORMAL" ? r.flag : null;
    out.push({
      name,
      value,
      unit:
        String(r.unit ?? "")
          .trim()
          .slice(0, 30) || null,
      range:
        String(r.range ?? "")
          .trim()
          .slice(0, 60) || null,
      flag,
    });
  }
  return out;
}

export const hasOutOfRange = (values: ResultValue[]) => values.some((v) => v.flag !== null);

/** ¿Los bytes son un PDF? (Los resultados se adjuntan solo en PDF.) */
export function isPdf(buffer: Uint8Array) {
  return buffer.length > 4 && buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d;
}

export const MAX_RESULT_PDF_BYTES = 15 * 1024 * 1024;

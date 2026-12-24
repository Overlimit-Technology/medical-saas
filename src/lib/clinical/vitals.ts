import type { ConsultationVitalKey } from "@/domain/consultations/entities/Consultation";
import type { AttentionField, AttentionTypeDef } from "./attentionTypes";
import { CONSULTATION_VITALS, CONSULTATION_VITAL_KEYS } from "@/domain/consultations/entities/ConsultationCodes";

/**
 * Lectura de un signo vital tal como se escribe («38,7», «72 kg», «120 mmHg»). Un valor imposible no se guarda ni deja
 * firmar: se dice cuál es, entre qué valores va y, si se adivina la coma que faltó, se ofrece corregirlo.
 */

export function vitalNumber(raw: string | undefined | null): number | null {
  const m = /^(-?\d+(?:\.\d+)?)\s*(?:[a-z°º%/]+\d*)?$/i.exec((raw ?? "").trim().replace(",", "."));
  return m ? Number(m[1]) : null;
}

const show = (n: number) => String(n).replace(".", ",");
const inRange = (key: ConsultationVitalKey, n: number) => n >= CONSULTATION_VITALS[key].min && n <= CONSULTATION_VITALS[key].max;

/** «387» → «38,7»; «1,72» → «172». Solo si el resultado calza justo con lo que se puede medir. */
function likely(n: number, range: { min: number; max: number; decimals: number }): string | null {
  for (const factor of [0.1, 10, 100, 0.01]) {
    const value = Number((n * factor).toFixed(4));
    if (value >= range.min && value <= range.max && Number(value.toFixed(range.decimals)) === value) return show(value);
  }
  return null;
}

const impossible = (n: number, range: { min: number; max: number }) => `${show(n)} no es posible: va entre ${show(range.min)} y ${show(range.max)}.`;

export type VitalReading = { value: number | null; problem: string | null; fix: string | null };

export function readVital(key: ConsultationVitalKey, raw: string | undefined | null): VitalReading {
  const text = (raw ?? "").trim();
  if (!text) return { value: null, problem: null, fix: null };
  const meta = CONSULTATION_VITALS[key];
  const n = vitalNumber(text);
  if (n === null) return { value: null, problem: `«${text}» no es un número.`, fix: null };
  if (!inRange(key, n)) return { value: null, problem: impossible(n, meta), fix: likely(n, meta) };
  return { value: Number(n.toFixed(meta.decimals)), problem: null, fix: null };
}

export type VitalProblem = { key: ConsultationVitalKey; label: string; problem: string; /** Valores que lo corrigen. */ fix: Partial<Record<ConsultationVitalKey, string>> | null };

/** Todo lo que impide firmar: valores imposibles y la presión escrita al revés. */
export function vitalProblems(vitals: Partial<Record<ConsultationVitalKey, string>> | undefined): VitalProblem[] {
  const out: VitalProblem[] = [];
  for (const key of CONSULTATION_VITAL_KEYS) {
    const r = readVital(key, vitals?.[key]);
    if (r.problem) out.push({ key, label: CONSULTATION_VITALS[key].label, problem: r.problem, fix: r.fix ? { [key]: r.fix } : null });
  }
  const high = readVital("systolicBp", vitals?.systolicBp).value;
  const low = readVital("diastolicBp", vitals?.diastolicBp).value;
  if (high !== null && low !== null && high <= low) out.push({ key: "systolicBp", label: "Presión", problem: `${high}/${low} está al revés: la primera siempre es mayor.`, fix: high < low ? { systolicBp: String(low), diastolicBp: String(high) } : null });
  return out;
}

/** El peso y la talla de una especialidad son los mismos que se toman como signo vital. */
const SAME_AS: Record<string, ConsultationVitalKey> = { "body.weight": "weight", "body.height": "height" };

/**
 * Mediciones del cuerpo dentro de la ficha de cada especialidad (peso, talla, cintura, grasa…). Lo demás —calorías,
 * sesiones, vasos de agua— es criterio del profesional: el rango orienta, pero no impide firmar.
 */
export function readMeasure(field: Pick<AttentionField, "id" | "kind" | "min" | "max" | "step">, raw: string | undefined | null): { problem: string | null; fix: string | null } {
  const text = (raw ?? "").trim();
  if (field.kind !== "number" || !field.id.startsWith("body.") || !text) return { problem: null, fix: null };
  const same = SAME_AS[field.id];
  if (same) return readVital(same, text);
  const n = vitalNumber(text);
  if (n === null) return { problem: `«${text}» no es un número.`, fix: null };
  const range = { min: field.min ?? 0, max: field.max ?? Infinity, decimals: field.step && field.step < 1 ? 1 : 0 };
  return n >= range.min && n <= range.max ? { problem: null, fix: null } : { problem: impossible(n, range), fix: likely(n, range) };
}

export type MeasureProblem = { id: string; label: string; problem: string; fix: string | null };

export function measureProblems(type: Pick<AttentionTypeDef, "blocks"> | null | undefined, blocks: Record<string, string> | undefined): MeasureProblem[] {
  return (type?.blocks ?? []).flatMap((b) =>
    b.fields.flatMap((f) => {
      const r = readMeasure(f, blocks?.[f.id]);
      return r.problem ? [{ id: f.id, label: f.label, problem: r.problem, fix: r.fix }] : [];
    }),
  );
}

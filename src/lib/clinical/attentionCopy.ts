import type { ConsultationDraft, PreviousFieldValue } from "@/domain/consultations/entities/Consultation";
import type { AttentionTypeDef } from "./attentionTypes";

/**
 * El documento de una atención, con todo lo que se necesita para mostrarlo e imprimirlo. Antes de firmar se arma con lo
 * que hay en pantalla; al firmar lo arma el servidor con lo que quedó guardado, y esa copia ya no cambia aunque después
 * se edite el paciente, la plantilla o la firma del profesional.
 */
export type AttentionCopy = {
  v: 1;
  clinicName: string;
  startAt: string;
  doctor: { name: string; specialty: string | null; rut: string | null; signature: string | null };
  patient: { fullName: string; run: string; age: number | null; gender: string | null };
  attention: AttentionTypeDef | null;
  /** Alergias tal como estaban en la ficha ("" = nadie las había anotado). */
  allergies: string;
  draft: ConsultationDraft;
  /** Solo lo que el documento usa de atenciones anteriores (la talla en nutrición). */
  previousFields: Record<string, PreviousFieldValue>;
  /** Recetas emitidas en esta cita y no anuladas. */
  prescriptions: string[];
  /** Receta escrita a mano en versiones anteriores de la app: nadie revisó sus alergias. */
  handwritten: string;
};

/** Notas internas del profesional: no salen en el documento ni en su copia. */
const INTERNAL = ["privateNote", "aiNotes"] as const;
/** Datos de otras atenciones con que se calcula la evaluación nutricional. */
const CARRIED = ["body.height", "nutri.sex", "nutri.activity", "nutri.activityLevel"];

/** Lo escrito a mano en la sección Receta, sin las recetas emitidas que la versión anterior pegaba ahí. */
export function handwrittenRx(section: string | undefined, issued: string[]): string {
  let text = section ?? "";
  for (const rx of issued) text = text.replace(rx.trim(), "");
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

export function attentionCopy(input: Omit<AttentionCopy, "v" | "handwritten" | "prescriptions"> & { prescriptions: Array<{ text: string; voided: boolean }> }): AttentionCopy {
  const sections = { ...input.draft.sections };
  const handwritten = handwrittenRx(sections.prescription, input.prescriptions.map((p) => p.text));
  delete sections.prescription;
  for (const key of INTERNAL) delete sections[key];
  return {
    v: 1,
    clinicName: input.clinicName,
    startAt: input.startAt,
    doctor: input.doctor,
    patient: input.patient,
    attention: input.attention,
    allergies: input.allergies,
    draft: { sections, vitals: input.draft.vitals, blocks: input.draft.blocks ?? {} },
    previousFields: Object.fromEntries(CARRIED.flatMap((k) => (input.previousFields[k] ? [[k, input.previousFields[k]]] : []))),
    prescriptions: input.prescriptions.filter((p) => !p.voided).map((p) => p.text),
    handwritten,
  };
}

/** Folio impreso: el mismo de siempre, sacado de la cita; sin cita, de la atención. */
export const folioOf = (id: string) => id.slice(-8).toUpperCase();

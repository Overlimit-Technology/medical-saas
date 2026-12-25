import type { ConsultationDraft, ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { NOTE_FORMATS, fieldIdsOf, type AttentionField, type AttentionTypeDef } from "./attentionTypes";
import { displayValue } from "./fieldText";

/** Secciones que solo se ven en las atenciones con examen y diagnóstico. */
const CLASSIC: Array<[ConsultationSectionKey, string]> = [
  ["anamnesis", "Historia"],
  ["physicalExam", "Examen físico"],
  ["diagnosis", "Diagnóstico"],
  ["diagnosisCode", "Código CIE-10"],
  ["differential", "Otros diagnósticos posibles"],
  ["procedures", "Procedimientos"],
];
const MAX = 8000;

export const isClassic = (type: AttentionTypeDef | null | undefined) => !type || Boolean(type.classicStages);

/** Dónde se escribe con libertad en ese tipo: la nota, la historia o el primer campo largo. */
function freeText(type: AttentionTypeDef): { section: ConsultationSectionKey } | { block: string } | null {
  if (type.classicStages) return { section: "anamnesis" };
  const note = NOTE_FORMATS[type.noteFormat].fields[0]?.id ?? type.blocks.flatMap((b) => b.fields).find((f) => f.kind === "longtext")?.id;
  return note ? { block: note } : null;
}

/**
 * Al cambiar el tipo de una atención ya empezada no se pierde nada: lo que el nuevo tipo no pregunta pasa, con su
 * nombre, al texto libre. Devuelve solo lo que cambia y los nombres de lo que se movió.
 */
export function carryOver(from: AttentionTypeDef | null, to: AttentionTypeDef, saved: ConsultationDraft): { draft: ConsultationDraft; moved: string[]; problem: string | null } {
  // En las atenciones con examen y diagnóstico la nota por partes no se muestra.
  const keeps = fieldIdsOf(to.classicStages ? { blocks: to.blocks, noteFormat: "none" } : to);
  const known = new Map<string, Pick<AttentionField, "label" | "kind" | "unit" | "max">>(
    from ? [...from.blocks.flatMap((b) => b.fields.map((f) => [f.id, f] as const)), ...NOTE_FORMATS[from.noteFormat].fields.map((f) => [f.id, { label: f.label, kind: "longtext" as const }] as const)] : [],
  );
  const sections: ConsultationDraft["sections"] = {};
  const blocks: Record<string, string> = {};
  const moved: string[] = [];
  const lines: string[] = [];

  for (const [id, value] of Object.entries(saved.blocks ?? {})) {
    if (!value.trim() || keeps.has(id)) continue;
    const field = known.get(id);
    const label = field?.label ?? "Dato anterior";
    lines.push(`${label}: ${field ? displayValue(field, value) : value}`);
    moved.push(label);
    blocks[id] = "";
  }
  if (isClassic(from) && !to.classicStages) {
    for (const [key, label] of CLASSIC) {
      const value = saved.sections[key]?.trim();
      if (!value) continue;
      lines.push(`${label}: ${value}`);
      moved.push(label);
      sections[key] = "";
    }
  }
  if (!lines.length) return { draft: { sections, vitals: {}, blocks }, moved, problem: null };

  const target = freeText(to);
  if (!target) return { draft: { sections: {}, vitals: {}, blocks: {} }, moved, problem: `Ese tipo no tiene dónde dejar lo que ya escribiste (${moved.join(", ")}).` };
  const before = ("section" in target ? saved.sections[target.section] : saved.blocks?.[target.block]) ?? "";
  const text = [before.trim(), lines.join("\n")].filter(Boolean).join("\n\n");
  if (text.length > MAX) return { draft: { sections: {}, vitals: {}, blocks: {} }, moved, problem: "Hay demasiado texto para pasarlo al otro tipo. Acórtalo y prueba de nuevo." };
  if ("section" in target) sections[target.section] = text;
  else blocks[target.block] = text;
  return { draft: { sections, vitals: {}, blocks }, moved, problem: null };
}

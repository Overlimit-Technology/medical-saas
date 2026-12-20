/**
 * 4.1 · Receta estructurada (reglas puras): ítems, validación, texto y tabla para el PDF.
 */
import { needsOfficialForm, type SaleCondition } from "./vademecum";

export type PrescriptionItem = {
  /** Del vademécum; null = escrito a mano (no está en el catálogo). */
  medicationId: string | null;
  drug: string;
  activeIngredient: string | null;
  form: string | null;
  strength: string | null;
  saleCondition: SaleCondition | null;
  dose: string;
  frequency: string;
  duration: string;
  route: string;
  instructions: string;
};

export const ROUTES = ["Oral", "Sublingual", "Tópica", "Oftálmica", "Ótica", "Nasal", "Inhalatoria", "Rectal", "Vaginal", "Intramuscular", "Subcutánea", "Intravenosa", "Transdérmica"];
export const FREQUENCIES = ["Cada 4 horas", "Cada 6 horas", "Cada 8 horas", "Cada 12 horas", "Cada 24 horas", "Una vez al día", "Dos veces al día", "Tres veces al día", "En la noche", "Si hay dolor", "Si hay fiebre", "Dosis única"];
export const DURATIONS = ["3 días", "5 días", "7 días", "10 días", "14 días", "1 mes", "3 meses", "Uso permanente", "Hasta el control"];

export const MAX_ITEMS = 20;

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Normaliza lo que llega del navegador o de la base (nunca confiar en la forma). */
export function normalizeItems(raw: unknown): PrescriptionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ITEMS).flatMap((r): PrescriptionItem[] => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const drug = clean(o.drug, 200);
    if (!drug) return [];
    const sc = clean(o.saleCondition, 20);
    return [
      {
        medicationId: clean(o.medicationId, 40) || null,
        drug,
        activeIngredient: clean(o.activeIngredient, 300) || null,
        form: clean(o.form, 120) || null,
        strength: clean(o.strength, 80) || null,
        saleCondition: (["DIRECTA", "RECETA", "RETENIDA", "CHEQUE", "DESCONOCIDA"].includes(sc) ? sc : null) as SaleCondition | null,
        dose: clean(o.dose, 80),
        frequency: clean(o.frequency, 80),
        duration: clean(o.duration, 80),
        route: clean(o.route, 40),
        instructions: clean(o.instructions, 400),
      },
    ];
  });
}

export type IssueCheck = { ok: true } | { ok: false; reason: string; officialForm?: string[] };

/** Antes de emitir: al menos un fármaco, cada uno con dosis, frecuencia y duración, y ninguno de receta retenida o cheque. */
export function canIssue(items: PrescriptionItem[]): IssueCheck {
  if (!items.length) return { ok: false, reason: "Agrega al menos un medicamento." };
  const official = items.filter((i) => needsOfficialForm(i.saleCondition)).map((i) => i.drug);
  if (official.length)
    return {
      ok: false,
      officialForm: official,
      reason: `${official.join(", ")} ${official.length === 1 ? "requiere" : "requieren"} receta retenida o receta cheque: se emite${official.length === 1 ? "" : "n"} en el formulario oficial, no desde Zensya. Quíta${official.length === 1 ? "lo" : "los"} de esta receta.`,
    };
  const incomplete = items.filter((i) => !i.dose || !i.frequency || !i.duration).map((i) => i.drug);
  if (incomplete.length) return { ok: false, reason: `Falta dosis, frecuencia o duración en: ${incomplete.join(", ")}.` };
  return { ok: true };
}

/** Nombre del fármaco como se imprime: «Paracetamol 500 mg comprimidos (Panadol)». */
export function drugLabel(i: Pick<PrescriptionItem, "drug" | "activeIngredient" | "form" | "strength">): string {
  const main = i.activeIngredient && i.activeIngredient.toLowerCase() !== i.drug.toLowerCase() ? i.activeIngredient : i.drug;
  const parts = [main];
  if (i.strength && !main.toLowerCase().includes(i.strength.toLowerCase())) parts.push(i.strength);
  if (i.form) parts.push(i.form.toLowerCase());
  const brand = main === i.drug ? "" : ` (${i.drug})`;
  return parts.join(" ") + brand;
}

/** «1 comprimido cada 8 horas por 5 días, vía oral. Tomar con comida.» */
export function posology(i: Pick<PrescriptionItem, "dose" | "frequency" | "duration" | "route" | "instructions">): string {
  const main = [i.dose, i.frequency ? i.frequency.toLowerCase() : "", i.duration ? `por ${i.duration.toLowerCase()}` : ""].filter(Boolean).join(" ");
  const route = i.route ? `vía ${i.route.toLowerCase()}` : "";
  const first = [main, route].filter(Boolean).join(", ");
  return [first ? `${first}.` : "", i.instructions].filter(Boolean).join(" ");
}

/** Filas de la tabla de medicamentos del PDF. */
export function prescriptionTable(items: PrescriptionItem[]) {
  return {
    columns: [
      { label: "N.º", weight: 6 },
      { label: "Medicamento", weight: 38 },
      { label: "Indicación", weight: 56 },
    ],
    rows: items.map((i, n) => [String(n + 1), drugLabel(i), posology(i)]),
  };
}

/** Versión en texto (para {{consulta.receta}} en documentos sin tabla y para la ficha impresa). */
export function prescriptionText(items: PrescriptionItem[]): string {
  return items.map((i, n) => `${n + 1}. ${drugLabel(i)}: ${posology(i)}`).join("\n");
}

/**
 * Parte los bloques de la plantilla donde aparece {{consulta.receta}}: lo de antes va arriba de la tabla y lo de
 * después, abajo. Sin el dato, la tabla queda al final del texto de la plantilla.
 */
export function splitAtVariable<B extends { kind: string; runs?: Array<{ variable?: string; text: string }> }>(blocks: B[], key: string): { before: B[]; after: B[]; found: boolean } {
  const idx = blocks.findIndex((b) => b.runs?.some((r) => r.variable === key));
  if (idx < 0) return { before: blocks, after: [], found: false };
  const block = blocks[idx];
  const rest = (block.runs ?? []).filter((r) => r.variable !== key && r.text.trim());
  const keep = rest.length ? [{ ...block, runs: rest } as B] : [];
  return { before: [...blocks.slice(0, idx), ...keep], after: blocks.slice(idx + 1), found: true };
}

import { VADEMECUM, type DrugControl, type VademecumEntry } from "./vademecum";

/**
 * F-006 · Reglas de las recetas (sin base de datos): limpieza de cada medicamento y su posología, buscador del
 * vademécum, texto para la ficha y avisos por alergias registradas del paciente.
 */

export class PrescriptionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
    readonly code?: "ALLERGY",
    readonly warnings?: AllergyWarning[],
  ) {
    super(message);
  }
}

export type RxItem = {
  name: string;
  presentation: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  quantity: string;
  instructions: string;
};

export const RX_LIMITS = { items: 20, name: 120, presentation: 80, field: 80, instructions: 300, notes: 1000 } as const;
export const ROUTES = ["Oral", "Sublingual", "Tópica", "Oftálmica", "Ótica", "Nasal", "Inhalatoria", "Vaginal", "Rectal", "Intramuscular", "Subcutánea", "Endovenosa"] as const;
export const FREQUENCIES = ["Cada 4 horas", "Cada 6 horas", "Cada 8 horas", "Cada 12 horas", "Cada 24 horas", "Una vez al día en la mañana", "Una vez al día en la noche", "Dosis única", "Si hay dolor o fiebre (SOS)"] as const;
export const DURATIONS = ["Por 3 días", "Por 5 días", "Por 7 días", "Por 10 días", "Por 14 días", "Por 30 días", "Uso crónico", "Hasta nuevo control"] as const;
export const CONTROL_LABEL: Record<DrugControl, string> = {
  retenida: "Receta retenida",
  cheque: "Requiere receta cheque oficial",
};

/** Minúsculas, sin tildes ni signos: sirve para buscar y comparar nombres. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Valida y limpia los medicamentos. Cada uno necesita nombre y alguna indicación de cómo usarlo. */
export function cleanItems(raw: unknown): RxItem[] {
  if (!Array.isArray(raw) || !raw.length) throw new PrescriptionError("Agrega al menos un medicamento.");
  if (raw.length > RX_LIMITS.items) throw new PrescriptionError(`Una receta puede tener hasta ${RX_LIMITS.items} medicamentos.`);
  const seen = new Set<string>();
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const n = i + 1;
    if (typeof o.name === "string" && o.name.trim().length > RX_LIMITS.name) throw new PrescriptionError(`El nombre del medicamento ${n} es demasiado largo.`);
    const item: RxItem = {
      name: clip(o.name, RX_LIMITS.name),
      presentation: clip(o.presentation, RX_LIMITS.presentation),
      dose: clip(o.dose, RX_LIMITS.field),
      route: clip(o.route, RX_LIMITS.field),
      frequency: clip(o.frequency, RX_LIMITS.field),
      duration: clip(o.duration, RX_LIMITS.field),
      quantity: clip(o.quantity, RX_LIMITS.field),
      instructions: clip(o.instructions, RX_LIMITS.instructions),
    };
    if (!item.name) throw new PrescriptionError(`Escribe el nombre del medicamento ${n}.`);
    if (!item.dose && !item.frequency && !item.instructions) throw new PrescriptionError(`Indica cómo usar ${item.name}: dosis, frecuencia o indicaciones.`);
    const key = `${normalize(item.name)}|${normalize(item.presentation)}`;
    if (seen.has(key)) throw new PrescriptionError(`${item.name} está repetido en la receta.`);
    seen.add(key);
    return item;
  });
}

export function cleanNotes(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") throw new PrescriptionError("Las indicaciones generales no son válidas.");
  const text = raw.trim();
  if (text.length > RX_LIMITS.notes) throw new PrescriptionError(`Las indicaciones generales pueden tener hasta ${RX_LIMITS.notes} caracteres.`);
  return text || null;
}

/** «1 comprimido, oral, cada 8 horas, por 5 días» (lo vacío se omite). */
export function posology(item: Pick<RxItem, "dose" | "route" | "frequency" | "duration">): string {
  return [item.dose, item.route ? item.route.toLowerCase() : "", item.frequency ? lowerFirst(item.frequency) : "", item.duration ? lowerFirst(item.duration) : ""].filter(Boolean).join(", ");
}

const lowerFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);

/** Una línea por medicamento para la ficha y la consulta. */
export function itemLine(item: RxItem): string {
  const head = [item.name, item.presentation].filter(Boolean).join(" ");
  const parts = [posology(item), item.quantity ? `Cantidad: ${item.quantity}` : "", item.instructions].filter(Boolean);
  return parts.length ? `${head}: ${parts.join(". ")}` : head;
}

export function prescriptionText(items: RxItem[], notes: string | null, number?: number): string {
  const lines = items.map((i, k) => `${k + 1}. ${itemLine(i)}`);
  if (notes) lines.push(`Indicaciones: ${notes}`);
  return (number ? `Receta N.º ${number}\n` : "") + lines.join("\n");
}

/** Clave para agrupar posologías anteriores de un mismo medicamento. */
export const drugKey = (name: string) => normalize(name).slice(0, 80);

const byName = new Map(VADEMECUM.map((e) => [drugKey(e.name), e]));
export const vademecumEntry = (name: string): VademecumEntry | null => byName.get(drugKey(name)) ?? null;

/** El control más exigente entre los medicamentos (cheque > retenida). */
export function prescriptionControl(items: Pick<RxItem, "name">[]): DrugControl | null {
  const controls = items.map((i) => vademecumEntry(i.name)?.control).filter(Boolean);
  if (controls.includes("cheque")) return "cheque";
  if (controls.includes("retenida")) return "retenida";
  return null;
}

/** Busca por nombre o grupo, sin tildes. Primero los que empiezan con lo escrito, luego los que lo contienen. */
export function searchVademecum(q: string, limit = 12): VademecumEntry[] {
  const needle = normalize(q);
  if (needle.length < 2) return [];
  const scored: { e: VademecumEntry; score: number }[] = [];
  for (const e of VADEMECUM) {
    const name = normalize(e.name);
    const group = normalize(e.group);
    let score = -1;
    if (name.startsWith(needle)) score = 0;
    else if (name.split(" ").some((w) => w.startsWith(needle))) score = 1;
    else if (name.includes(needle)) score = 2;
    else if (group.split(" ").some((w) => w.startsWith(needle))) score = 3;
    if (score >= 0) scored.push({ e, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.e.name.localeCompare(b.e.name, "es"))
    .slice(0, limit)
    .map((s) => s.e);
}

/** Palabras de alergias que apuntan a un grupo completo. */
const ALLERGY_GROUPS: Record<string, string[]> = {
  penicilina: ["Penicilinas"],
  penicilinas: ["Penicilinas"],
  pnc: ["Penicilinas"],
  betalactamicos: ["Penicilinas", "Cefalosporinas"],
  cefalosporinas: ["Cefalosporinas"],
  cefalosporina: ["Cefalosporinas"],
  sulfa: ["Sulfonamidas"],
  sulfas: ["Sulfonamidas"],
  sulfonamidas: ["Sulfonamidas"],
  aine: ["AINE"],
  aines: ["AINE"],
  antiinflamatorios: ["AINE"],
  aspirina: ["AINE"],
  macrolidos: ["Macrólidos"],
  quinolonas: ["Quinolonas"],
  opioides: ["Opioides"],
  opiaceos: ["Opioides"],
  benzodiazepinas: ["Benzodiazepinas"],
};

/** Palabras que no dicen nada sobre a qué es alérgico el paciente. */
const STOP = new Set(["alergia", "alergias", "alergico", "alergica", "a", "al", "la", "el", "los", "las", "de", "del", "y", "o", "no", "sin", "con", "por", "refiere", "conocidas", "conocida", "niega", "medicamentos", "medicamento", "farmacos",
  // Palabras comunes a muchos nombres: solas no identifican un medicamento.
  "acido", "sulfato", "carbonato", "cloruro", "sodio", "bromuro", "vitamina", "insulina", "solucion", "fisiologica", "nasal", "oral",
  "lagrimas", "artificiales", "hialuronato", "micronizada", "emergencia", "anticoncepcion", "probiotico", "liberacion", "prolongada"]);

export type AllergyWarning = { item: string; reason: string };

/**
 * Cruza las alergias escritas en los antecedentes con los medicamentos: por nombre (alguna palabra de la alergia
 * aparece en el nombre) o por grupo (p. ej. «penicilina» avisa en amoxicilina). Es una ayuda, no un filtro: el
 * profesional confirma y queda registrado.
 */
export function allergyWarnings(items: Pick<RxItem, "name">[], allergiesText: string | null | undefined): AllergyWarning[] {
  const text = normalize(allergiesText ?? "");
  if (!text || /^(no|niega|sin)( (alergias?|conocidas?|refiere))*$/.test(text)) return [];
  const words = text.split(" ").filter((w) => w.length >= 4 && !STOP.has(w));
  const out: AllergyWarning[] = [];
  for (const item of items) {
    const name = normalize(item.name);
    const entry = vademecumEntry(item.name);
    const hitWord = words.find((w) => name.split(" ").some((n) => n.length >= 4 && !STOP.has(n) && (n.startsWith(w) || w.startsWith(n))));
    if (hitWord) {
      out.push({ item: item.name, reason: `Alergia registrada: «${hitWord}».` });
      continue;
    }
    const group = entry ? words.find((w) => ALLERGY_GROUPS[w]?.includes(entry.group)) : undefined;
    if (group && entry) out.push({ item: item.name, reason: `Es del grupo ${entry.group} y hay alergia registrada a «${group}».` });
  }
  return out;
}

/**
 * 4.1 · Corta los bloques de una plantilla en la variable indicada (p. ej. {{consulta.receta}}): lo de antes va sobre
 * la tabla de medicamentos y lo de después, bajo ella. Si la variable no está, todo queda antes.
 */
export function splitAtVariable<B extends { kind: string; runs?: Array<{ variable?: string; text: string }> }>(blocks: B[], key: string): { before: B[]; after: B[]; found: boolean } {
  const idx = blocks.findIndex((b) => b.runs?.some((r) => r.variable === key));
  if (idx < 0) return { before: blocks, after: [], found: false };
  const block = blocks[idx];
  const rest = (block.runs ?? []).filter((r) => r.variable !== key && r.text.trim());
  const keep = rest.length ? [{ ...block, runs: rest } as B] : [];
  return { before: [...blocks.slice(0, idx), ...keep], after: blocks.slice(idx + 1), found: true };
}

/** El vademécum con buscador (base y registro del ISP) está en Plus y Total; en Esencial y Consulta se escribe a mano. */
export const planHasVademecum = (planKey: string) => planKey === "plus" || planKey === "total";

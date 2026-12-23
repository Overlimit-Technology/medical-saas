/**
 * A quién invitar primero a un evento o promoción. Reglas puras (sin base).
 * Solo mira: eventos anteriores, tratamientos relacionados e intereses que el paciente declaró.
 * Nunca diagnósticos ni notas, y los tratamientos de salud mental no cuentan (dato sensible).
 */
export const INTERESTS = [
  { key: "talleres", label: "Talleres y charlas", words: ["taller", "charla", "curso", "clase", "seminario"] },
  { key: "bienestar", label: "Bienestar", words: ["bienestar", "yoga", "meditacion", "mindfulness", "relajacion", "espiritual", "respiracion", "masaje", "reiki", "autocuidado"] },
  { key: "deporte", label: "Deporte y movimiento", words: ["deporte", "deportiv", "ejercicio", "entrenamiento", "running", "corredor", "pilates", "kinesio", "movilidad", "postura"] },
  { key: "nutricion", label: "Nutrición", words: ["nutricion", "nutricional", "alimentacion", "cocina", "receta", "dieta", "saludable"] },
] as const;
export type InterestKey = (typeof INTERESTS)[number]["key"];
export const INTEREST_KEYS = INTERESTS.map((i) => i.key) as [InterestKey, ...InterestKey[]];

export function readInterests(raw: unknown): InterestKey[] {
  return Array.isArray(raw) ? INTEREST_KEYS.filter((k) => raw.includes(k)) : [];
}
export const interestLabels = (raw: unknown) => INTERESTS.filter((i) => readInterests(raw).includes(i.key)).map((i) => i.label);

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const SENSITIVE = /psico|psiqui|salud mental|mental|ansiedad|depresi|duelo|trauma|adicci|alcohol|droga|terapia de pareja|sexual|suicid|estres|bipolar|esquizo|tdah|autis|vih|its\b/;
export const isSensitiveTreatment = (name: string) => SENSITIVE.test(plain(name));

const COMMON = new Set(["sesion", "sesiones", "control", "consulta", "evaluacion", "tratamiento", "terapia", "atencion", "clinica", "paciente", "pacientes", "primera", "general", "completo", "completa", "grupal", "gratis", "evento", "promocion", "descuento", "nuestra", "nuestro", "sobre", "para", "todos", "todas"]);
const stems = (text: string) => new Set(plain(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !COMMON.has(w)).map((w) => w.slice(0, 7)));

/** Los temas de «Me interesa» que toca un texto. */
export function topicsOf(text: string): InterestKey[] {
  const t = plain(text);
  return INTERESTS.filter((i) => i.words.some((w) => new RegExp(`\\b${w}`).test(t))).map((i) => i.key);
}

/** ¿El tratamiento se parece al evento? Comparten una palabra propia o un tema (salvo «talleres», que es un formato). */
export function isRelatedTreatment(treatment: string, text: string) {
  if (isSensitiveTreatment(treatment)) return false;
  const words = stems(text);
  if (Array.from(stems(treatment)).some((w) => words.has(w))) return true;
  const topics = topicsOf(text);
  return topicsOf(treatment).some((k) => k !== "talleres" && topics.includes(k));
}

export type PersonFacts = { attended: number; treatments: string[]; interests: unknown };

/** Puntaje y motivos, en palabras que se pueden mostrar tal cual. */
export function affinity(p: PersonFacts, text: string): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (p.attended > 0) {
    score += 3 + Math.min(p.attended, 5);
    reasons.push(p.attended === 1 ? "Fue a 1 evento" : `Fue a ${p.attended} eventos`);
  }
  const topics = topicsOf(text);
  const shared = INTERESTS.filter((i) => topics.includes(i.key) && readInterests(p.interests).includes(i.key));
  if (shared.length) {
    score += 4 * shared.length;
    reasons.push(`Le interesa: ${shared.map((i) => i.label.toLowerCase()).join(", ")}`);
  }
  const related = Array.from(new Set(p.treatments)).filter((t) => isRelatedTreatment(t, text));
  if (related.length) {
    score += 2 + Math.min(related.length, 2);
    reasons.push(`Se atendió en ${related[0]}`);
  }
  return { score, reasons };
}

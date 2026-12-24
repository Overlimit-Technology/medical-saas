/**
 * IA05 · Armado del resumen clínico de un vistazo (sin IA): diagnósticos activos, alergias y alertas, medicamentos,
 * últimos exámenes, tratamientos en curso y última evolución. Recibe datos ya descifrados y no toca la base.
 */

export type SnapshotVisit = {
  id: string;
  date: string;
  professional: string;
  attention: string;
  /** Área de salud mental si la nota es reservada para quien mira. */
  reserved?: string | null;
  chiefComplaint: string;
  diagnosis: string;
  evolution: string;
  prescription: string;
  indications: string;
  carePlan: string;
  referral: string;
};

export type SnapshotExam = {
  id: string;
  number: number;
  status: string;
  statusLabel: string;
  createdAt: string;
  items: string[];
  outOfRange: boolean;
  partial: boolean;
};

export type SnapshotInput = {
  background: { allergies: string; diseases: string; medications: string; surgeries: string; updatedAt: string | null };
  /** Atenciones cerradas, de la más reciente a la más antigua. */
  visits: SnapshotVisit[];
  plans: Array<{ name: string; done: number; total: number }>;
  exams: SnapshotExam[];
};

export type ClinicalSnapshot = {
  alerts: Array<{ kind: "allergy" | "disease" | "exam"; text: string; examId?: string }>;
  diagnoses: Array<{ text: string; date: string; visitId: string; times: number }>;
  medications: Array<{ text: string; source: "background" | "visit"; visitId?: string; date?: string }>;
  exams: SnapshotExam[];
  treatments: Array<{ name: string; done: number; total: number }>;
  lastEvolution: { visitId: string; date: string; professional: string; attention: string; text: string } | null;
  visitsCount: number;
  /** Notas de salud mental que existen y quien mira no puede leer: se avisa, para que nadie crea que vio todo. */
  reserved: { count: number; area: string } | null;
  empty: boolean;
};

export const SNAPSHOT_LIMITS = { diagnoses: 8, medications: 12, exams: 5, visitsScanned: 60 } as const;

/** Sin alergias conocidas se escribe de muchas formas: no es una alerta. */
const NO_ALLERGY = /^(no|ninguna?|niega|sin|nada|-|n\/?a|no refiere|no conocidas?)\b/i;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** Separa un texto en ítems por línea, punto y coma o viñeta. */
export function splitItems(text: string): string[] {
  return text
    .split(/\r?\n|;|•/)
    .map((s) => s.replace(/^[-*·\s]+/, "").trim())
    .filter((s) => s.length > 1);
}

export function buildClinicalSnapshot(input: SnapshotInput): ClinicalSnapshot {
  const visits = input.visits.slice(0, SNAPSHOT_LIMITS.visitsScanned);
  const alerts: ClinicalSnapshot["alerts"] = [];
  for (const a of splitItems(input.background.allergies)) if (!NO_ALLERGY.test(a)) alerts.push({ kind: "allergy", text: a });
  for (const d of splitItems(input.background.diseases)) if (!NO_ALLERGY.test(d)) alerts.push({ kind: "disease", text: d });
  for (const e of input.exams)
    if (e.outOfRange && e.status !== "CANCELLED") alerts.push({ kind: "exam", text: `Orden N.º ${e.number}: valores fuera de rango`, examId: e.id });

  // Diagnósticos: los distintos, del más reciente; cuenta cuántas veces se repite.
  const seen = new Map<string, { text: string; date: string; visitId: string; times: number }>();
  for (const v of visits) {
    if (!v.diagnosis) continue;
    const key = norm(v.diagnosis);
    const found = seen.get(key);
    if (found) found.times += 1;
    else seen.set(key, { text: v.diagnosis, date: v.date, visitId: v.id, times: 1 });
  }
  const diagnoses = Array.from(seen.values()).slice(0, SNAPSHOT_LIMITS.diagnoses);

  // Medicamentos: los de antecedentes y la última receta (sin repetir).
  const medications: ClinicalSnapshot["medications"] = [];
  const medSeen = new Set<string>();
  for (const m of splitItems(input.background.medications)) {
    if (NO_ALLERGY.test(m) || medSeen.has(norm(m))) continue;
    medSeen.add(norm(m));
    medications.push({ text: m, source: "background" });
  }
  const lastRx = visits.find((v) => v.prescription);
  if (lastRx) {
    for (const m of splitItems(lastRx.prescription)) {
      if (medSeen.has(norm(m))) continue;
      medSeen.add(norm(m));
      medications.push({ text: m, source: "visit", visitId: lastRx.id, date: lastRx.date });
    }
  }

  const last = visits.find((v) => v.evolution || v.chiefComplaint || v.indications || v.carePlan);
  const lastEvolution = last
    ? {
        visitId: last.id,
        date: last.date,
        professional: last.professional,
        attention: last.attention,
        text: last.evolution || [last.chiefComplaint, last.indications, last.carePlan].filter(Boolean).join("\n"),
      }
    : null;

  const hidden = visits.filter((v) => v.reserved);
  const reserved = hidden.length ? { count: hidden.length, area: Array.from(new Set(hidden.map((v) => v.reserved))).join(" y ") } : null;

  const exams = input.exams.slice(0, SNAPSHOT_LIMITS.exams);
  const treatments = input.plans.slice();
  const snapshot: ClinicalSnapshot = {
    alerts,
    diagnoses,
    medications: medications.slice(0, SNAPSHOT_LIMITS.medications),
    exams,
    treatments,
    lastEvolution,
    visitsCount: input.visits.length,
    reserved,
    empty: false,
  };
  snapshot.empty = !alerts.length && !diagnoses.length && !snapshot.medications.length && !exams.length && !treatments.length && !lastEvolution && !reserved;
  return snapshot;
}

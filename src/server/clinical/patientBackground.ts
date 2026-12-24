import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { saysNoAllergies } from "@/lib/prescriptions/recognize";
import { CONSULTATION_SECTIONS, CONSULTATION_SECTION_SYSTEM } from "@/domain/consultations/entities/ConsultationCodes";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { diffValues, recordVersion } from "./ClinicalVersions";

/**
 * Antecedentes generales del paciente (cifrados), los mismos en todas sus fichas. Las alergias se leen de un solo lugar
 * para la receta, la firma, el resumen y la sala: si nadie llenó los antecedentes, valen las de su última consulta.
 */

const LABEL = { allergies: "Alergias", diseases: "Enfermedades", medications: "Medicamentos", surgeries: "Cirugías", contraindications: "Contraindicaciones" } as const;
export type BackgroundKey = keyof typeof LABEL;
const KEYS = Object.keys(LABEL) as BackgroundKey[];
const MAX_CHARS = 4000;

/** recorded = tiene; none = se preguntó y no tiene; missing = nadie lo ha anotado; unreadable = no se pudo leer. */
export type AllergyStatus = "recorded" | "none" | "missing" | "unreadable";
export type PatientAllergies = { text: string; status: AllergyStatus };

export const allergiesOf = (text: string): PatientAllergies => {
  const clean = text.trim();
  return { text: clean, status: !clean ? "missing" : saysNoAllergies(clean) ? "none" : "recorded" };
};

type Db = Prisma.TransactionClient | typeof prisma;

/** Lo último que se escribió en una consulta sobre alergias o medicamentos. */
async function fromVisits(db: Db, clinicId: string, patientId: string, section: "allergies" | "currentMedication") {
  const row = await db.observation.findFirst({
    where: { clinicId, patientId, codeSystem: CONSULTATION_SECTION_SYSTEM, code: CONSULTATION_SECTIONS[section].code, valueString: { not: null } },
    orderBy: { effectiveAt: "desc" },
    select: { valueString: true },
  });
  return row?.valueString ? decryptField(row.valueString) : "";
}

export async function patientAllergies(clinicId: string, patientId: string): Promise<PatientAllergies> {
  try {
    const row = await prisma.patientBackground.findFirst({ where: { patientId, clinicId }, select: { data: true } });
    const saved = row?.data ? String((JSON.parse(decryptField(row.data)) as { allergies?: string }).allergies ?? "") : "";
    return allergiesOf(saved.trim() ? saved : await fromVisits(prisma, clinicId, patientId, "allergies"));
  } catch {
    // No poder leerlas no es lo mismo que no tener: quien receta lo tiene que saber.
    return { text: "", status: "unreadable" };
  }
}

/** Guarda solo los campos enviados; los demás quedan como estaban. Deja la versión anterior en el historial de cambios. */
export async function writeBackground(input: { clinicId: string; patientId: string; authorId: string; changes: Partial<Record<BackgroundKey, string>> }) {
  await ensureClinicalKeyReady();
  return prisma.$transaction(
    async (tx) => {
      const prev = await tx.patientBackground.findUnique({ where: { patientId: input.patientId }, select: { data: true } });
      let before: Record<string, string> = {};
      // Si lo guardado no se puede leer, se conserva tal cual en el historial de cambios antes de escribir encima.
      let unreadable: string | null = null;
      try {
        before = prev?.data ? (JSON.parse(decryptField(prev.data)) as Record<string, string>) : {};
      } catch {
        unreadable = prev?.data ?? null;
      }
      // La primera vez parte con lo que venía escrito en sus consultas, para no perderlo al anotar solo un dato.
      const base = prev ? before : { allergies: await fromVisits(tx, input.clinicId, input.patientId, "allergies"), medications: await fromVisits(tx, input.clinicId, input.patientId, "currentMedication") };
      const next = Object.fromEntries(KEYS.map((k) => [k, (input.changes[k] ?? (base as Record<string, string>)[k] ?? "").trim().slice(0, MAX_CHARS)]));
      const byKey = diffValues(before, next, KEYS);
      await recordVersion(tx, {
        clinicId: input.clinicId,
        patientId: input.patientId,
        recordType: "background",
        recordId: input.patientId,
        authorId: input.authorId,
        diff: {
          ...Object.fromEntries(Object.entries(byKey).map(([k, d]) => [LABEL[k as BackgroundKey] ?? k, d])),
          ...(unreadable ? { "Antecedentes que no se pudieron leer": { before: unreadable, after: "" } } : {}),
        },
      });
      const data = encryptField(JSON.stringify(next));
      return tx.patientBackground.upsert({
        where: { patientId: input.patientId },
        update: { data, updatedById: input.authorId },
        create: { clinicId: input.clinicId, patientId: input.patientId, data, updatedById: input.authorId },
      });
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}

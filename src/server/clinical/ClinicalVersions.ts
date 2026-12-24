import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";

/**
 * PA03 · Historial de cambios de los registros clínicos.
 *
 * Cada edición guarda una versión con quién, cuándo, qué campos cambiaron y sus valores antes y después (cifrados).
 * El autoguardado de una misma persona se agrupa: si la última versión es suya y de hace menos de 10 minutos, se
 * actualiza esa misma (conserva el «antes» original y pone el «después» nuevo). Si otra persona editó desde la
 * versión que la pantalla tenía, se responde «Conflicto» (409) para no pisar su trabajo.
 */

export type RecordType = "consultation" | "template_record" | "background";
export type FieldDiff = Record<string, { before: string; after: string }>;
type Db = Prisma.TransactionClient | typeof prisma;

export const COALESCE_MINUTES = 10;

export class ClinicalConflictError extends Error {
  readonly status = 409;
  readonly code = "CLINICAL_EDIT_CONFLICT";
  constructor() {
    super("Conflicto: otra persona editó este registro mientras lo tenías abierto. Recarga para ver sus cambios antes de seguir.");
  }
}

/** La atención ya está firmada: no se edita. */
export class VisitClosedError extends Error {
  readonly status = 409;
  readonly code = "VISIT_CLOSED";
  constructor() {
    super("Esta atención ya está firmada. Si falta algo, agrega una corrección.");
  }
}

/** Campos que cambiaron entre dos estados (los vacíos cuentan como ""). Pura: sin base ni cifrado. */
export function diffValues(before: Record<string, string>, after: Record<string, string>, only?: Iterable<string>): FieldDiff {
  const keys = only ? new Set(only) : new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: FieldDiff = {};
  for (const k of Array.from(keys)) {
    const b = (before[k] ?? "").trim();
    const a = (after[k] ?? "").trim();
    if (b !== a) out[k] = { before: b, after: a };
  }
  return out;
}

/** Junta una versión previa con cambios nuevos: el «antes» es el más antiguo; si vuelve al valor original, se quita. */
export function mergeDiffs(previous: FieldDiff, next: FieldDiff): FieldDiff {
  const out: FieldDiff = { ...previous };
  for (const [k, v] of Object.entries(next)) {
    const before = previous[k]?.before ?? v.before;
    if (before === v.after) delete out[k];
    else out[k] = { before, after: v.after };
  }
  return out;
}

export function readDiff(encrypted: string): FieldDiff {
  try {
    return JSON.parse(decryptField(encrypted)) as FieldDiff;
  } catch {
    return {};
  }
}

async function lastVersion(db: Db, recordType: RecordType, recordId: string) {
  return db.clinicalRecordVersion.findFirst({ where: { recordType, recordId }, orderBy: { version: "desc" } });
}

/** Versión actual del registro (0 si nunca se editó). La pantalla la manda de vuelta como `baseVersion`. */
export async function currentVersion(recordType: RecordType, recordId: string, db: Db = prisma) {
  return (await lastVersion(db, recordType, recordId))?.version ?? 0;
}

/**
 * Revisa que nadie más haya editado desde `baseVersion`. Las versiones propias no cuentan como conflicto (son el
 * autoguardado de la misma persona en otra pestaña o equipo). Sin `baseVersion` no se revisa (llamados antiguos).
 */
export async function assertNoConflict(db: Db, input: { recordType: RecordType; recordId: string; baseVersion?: number | null; authorId: string }) {
  if (input.baseVersion === undefined || input.baseVersion === null) return;
  const others = await db.clinicalRecordVersion.count({
    where: { recordType: input.recordType, recordId: input.recordId, version: { gt: input.baseVersion }, NOT: { authorId: input.authorId } },
  });
  if (others > 0) throw new ClinicalConflictError();
}

/**
 * Guarda la versión de una edición (o la agrupa con la anterior de la misma persona). Devuelve el número de versión
 * vigente; si no cambió nada, la actual sin escribir.
 */
export async function recordVersion(
  db: Db,
  input: { clinicId: string; patientId: string; recordType: RecordType; recordId: string; authorId: string; diff: FieldDiff; now?: Date },
): Promise<number> {
  const last = await lastVersion(db, input.recordType, input.recordId);
  if (!Object.keys(input.diff).length) return last?.version ?? 0;
  const now = input.now ?? new Date();
  const recent = last && last.authorId === input.authorId && now.getTime() - last.updatedAt.getTime() < COALESCE_MINUTES * 60_000;
  if (recent) {
    const merged = mergeDiffs(readDiff(last.diff), input.diff);
    await db.clinicalRecordVersion.update({
      where: { id: last.id },
      data: { diff: encryptField(JSON.stringify(merged)), changedFields: Object.keys(merged), updatedAt: now },
    });
    return last.version;
  }
  const version = (last?.version ?? 0) + 1;
  await db.clinicalRecordVersion.create({
    data: {
      clinicId: input.clinicId,
      patientId: input.patientId,
      recordType: input.recordType,
      recordId: input.recordId,
      version,
      authorId: input.authorId,
      changedFields: Object.keys(input.diff),
      diff: encryptField(JSON.stringify(input.diff)),
      createdAt: now,
      updatedAt: now,
    },
  });
  return version;
}

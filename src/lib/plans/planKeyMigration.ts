import { LEGACY_PLAN_KEYS, type LegacyPlanKey, type PlanKey } from "./catalog";

export type PlanKeyChange = { id: string; clinicId: string; from: LegacyPlanKey; to: PlanKey };

/** Filas con llave antigua y su llave 2027. Las que ya están en 2027 (o no se reconocen) no se tocan. */
export function planKeyMigrations(rows: Array<{ id: string; clinicId: string; planKey: string }>): PlanKeyChange[] {
  return rows.flatMap((r) =>
    r.planKey in LEGACY_PLAN_KEYS ? [{ id: r.id, clinicId: r.clinicId, from: r.planKey as LegacyPlanKey, to: LEGACY_PLAN_KEYS[r.planKey as LegacyPlanKey] }] : [],
  );
}

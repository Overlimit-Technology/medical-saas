import { normalizeActions, type ActionMap, type PermissionAction, type UserPermission } from "./permissions";

/**
 * Lo que además se puede limitar dentro de cada parte. Solo están los límites que el servidor aplica de verdad:
 * ofrecer otro sería una casilla que no hace nada (tests/accessLimits.test.ts lo comprueba).
 */
export const LIMITS: Partial<Record<UserPermission, { title: string; actions: [PermissionAction, string][] }>> = {
  AGENDA: { title: "Citas", actions: [["create", "Agendar"], ["edit", "Mover y cambiar"], ["delete", "Anular"]] },
  PATIENTS: { title: "Pacientes", actions: [["create", "Agregar"], ["edit", "Cambiar datos"], ["delete", "Eliminar"], ["export", "Descargar"]] },
  CLINICAL_VISITS: { title: "Fichas", actions: [["create", "Crear"], ["edit", "Cambiar"]] },
  CAJA: { title: "Caja", actions: [["create", "Cobrar y registrar"], ["edit", "Corregir cobros"]] },
  LEADS: { title: "Interesados", actions: [["create", "Agregar"], ["edit", "Mover y cambiar"], ["delete", "Eliminar"], ["export", "Descargar"]] },
  TREATMENTS: { title: "Tratamientos", actions: [["create", "Agregar"], ["edit", "Cambiar"], ["delete", "Eliminar"]] },
  BOXES: { title: "Boxes", actions: [["create", "Agregar"], ["edit", "Cambiar"], ["delete", "Eliminar"]] },
};

/** Sin límites guardados, la persona puede hacer todo dentro de esa parte. */
export function allowed(actions: ActionMap | null, key: UserPermission): PermissionAction[] {
  const map = normalizeActions(actions);
  const all = (LIMITS[key]?.actions ?? []).map(([a]) => a);
  return map && key in map ? all.filter((a) => map[key]!.includes(a)) : all;
}

/** Guarda solo los límites que quitan algo. Si no hay ninguno, no guarda nada. */
export function cleanLimits(permissions: string[], actions: ActionMap | null): ActionMap | null {
  const out: ActionMap = {};
  for (const key of Object.keys(LIMITS) as UserPermission[]) {
    const list = allowed(actions, key);
    if (permissions.includes(key) && list.length < LIMITS[key]!.actions.length) out[key] = list;
  }
  return Object.keys(out).length ? out : null;
}

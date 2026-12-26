export const USER_PERMISSIONS = [
  // Etiquetas visibles con los nombres del rediseño (arquitectura.md, sección 7). Las claves no cambian.
  { key: "AGENDA", label: "Agenda" },
  { key: "CLINICAL_VISITS", label: "Ficha clínica y atenciones" },
  { key: "CHAT", label: "Chat del equipo" },
  { key: "CHAT_META", label: "Mensajes de pacientes" },
  { key: "LEADS", label: "Interesados" },
  { key: "PATIENTS", label: "Pacientes" },
  { key: "USERS", label: "Equipo" },
  { key: "TREATMENTS", label: "Tratamientos y precios" },
  { key: "BOXES", label: "Boxes" },
  { key: "SEGUIMIENTO", label: "Seguimiento de tratamientos" },
  // Sesión 8 (arquitectura.md, sección 7). Traspaso en la migración 20261113010000.
  { key: "CAJA", label: "Caja y cobros" },
  { key: "LIQUIDACIONES", label: "Liquidaciones" },
  { key: "REPORTES", label: "Reportes" },
  { key: "TAREAS", label: "Tareas" },
  // F-020: bodegas, productos y movimientos de stock.
  { key: "INVENTARIO", label: "Inventario" },
  // Rediseño fase 4: aprobar que otra persona atienda en lugar del profesional asignado (sala de kinesiología).
  { key: "REEMPLAZOS", label: "Autorizar reemplazos" },
  // Crear y enviar campañas, y armar formularios, enlaces y mensajes automáticos. Va aparte de LEADS porque llega a mucha gente a la vez.
  { key: "CAMPANAS", label: "Campañas y automatizaciones" },
] as const;

export type UserPermission = (typeof USER_PERMISSIONS)[number]["key"];

export function isUserPermission(value: string): value is UserPermission {
  return USER_PERMISSIONS.some((permission) => permission.key === value);
}

/**
 * Un ADMIN tiene todos los permisos de modulo de su sede. Los demas roles solo tienen los
 * permisos que un administrador les concedio de forma explicita (lista `permissions`).
 */
export function hasPermission(
  role: string | null | undefined,
  permissions: readonly string[] | null | undefined,
  permission: UserPermission,
  isSuperAdmin = false
) {
  if (isSuperAdmin === true || role === "ADMIN") return true;
  return Boolean(permissions?.includes(permission));
}

/** ¿Puede crear y enviar campañas, formularios y automatizaciones? Administración siempre; los demás, si se les dio ese permiso. */
export function canRunCampaigns(s: { role?: string | null; permissions?: readonly string[] | null; isSuperAdmin?: boolean }) {
  return hasPermission(s.role, s.permissions, "CAMPANAS", s.isSuperAdmin === true);
}

export function normalizePermissions(values: readonly string[] | null | undefined) {
  return Array.from(new Set((values ?? []).filter(isUserPermission)));
}

/**
 * Acciones dentro de un módulo. "view" = ver el módulo (lo que da el permiso del módulo); las demás
 * se conceden por módulo en el mapa `actions` de la persona o del cargo.
 */
export const PERMISSION_ACTIONS = ["view", "create", "edit", "delete", "export"] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];
export const ACTION_LABEL: Record<PermissionAction, string> = {
  view: "Ver",
  create: "Crear",
  edit: "Editar",
  delete: "Eliminar",
  export: "Exportar",
};
export type ActionMap = Partial<Record<UserPermission, PermissionAction[]>>;

export function isPermissionAction(value: string): value is PermissionAction {
  return (PERMISSION_ACTIONS as readonly string[]).includes(value);
}

/** Limpia un mapa de acciones que llega de la base o del cliente. null = sin mapa (todas las acciones). */
export function normalizeActions(value: unknown): ActionMap | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: ActionMap = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!isUserPermission(key) || !Array.isArray(list)) continue;
    out[key] = Array.from(new Set(list.filter((a): a is PermissionAction => typeof a === "string" && isPermissionAction(a) && a !== "view")));
  }
  return out;
}

/**
 * ¿Puede hacer esta acción en el módulo? Un ADMIN puede todo. Sin el permiso del módulo no se puede
 * nada. Si el módulo no tiene mapa de acciones, puede todo lo del módulo (así no se rompe lo de antes).
 */
export function canPerform(
  subject: { role?: string | null; permissions?: readonly string[] | null; actions?: unknown; isSuperAdmin?: boolean },
  permission: UserPermission,
  action: PermissionAction
) {
  if (subject.isSuperAdmin === true || subject.role === "ADMIN") return true;
  if (!subject.permissions?.includes(permission)) return false;
  if (action === "view") return true;
  const map = normalizeActions(subject.actions);
  if (!map || !(permission in map)) return true;
  return (map[permission] ?? []).includes(action);
}

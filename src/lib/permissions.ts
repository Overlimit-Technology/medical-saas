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

export function normalizePermissions(values: readonly string[] | null | undefined) {
  return Array.from(new Set((values ?? []).filter(isUserPermission)));
}

import { hasPermission, type UserPermission } from "@/lib/permissions";

/**
 * Autoriza una accion.
 * - Pasa si el rol esta en `allowed`.
 * - Si no, pasa solo si el usuario tiene concedido (explicitamente) alguno de los permisos indicados.
 * - Un rol sin permisos concedidos nunca pasa por el solo hecho de estar autenticado.
 * Para acciones delicadas (usuarios, borrados) usa solo la lista de roles, sin permiso.
 */
export function requireRole(
  subject: string | { role: string; isSuperAdmin?: boolean; permissions?: string[] },
  allowed: string[],
  permission?: UserPermission | UserPermission[]
) {
  const role = typeof subject === "string" ? subject : subject.role;
  const isSuperAdmin = typeof subject === "string" ? false : subject.isSuperAdmin === true;
  const permissions = typeof subject === "string" ? [] : subject.permissions;
  const permissionList = Array.isArray(permission) ? permission : permission ? [permission] : [];

  if (allowed.includes(role)) return;

  if (permissionList.some((item) => hasPermission(role, permissions, item, isSuperAdmin))) {
    return;
  }

  throw new Error("Acceso denegado.");
}

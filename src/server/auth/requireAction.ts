import { canPerform, type PermissionAction } from "@/lib/permissions";
import type { UserPermission } from "@/lib/permissions";

/**
 * Frena un endpoint de escritura (o de exportación) si la persona no tiene esa acción en el módulo.
 * Lanza "Acceso denegado.", que la API responde con 403. Úsalo en el backend: ocultar el botón no basta.
 */
export function requireAction(
  session: { role: string; isSuperAdmin?: boolean; permissions: readonly string[]; actions?: unknown },
  permission: UserPermission,
  action: PermissionAction
) {
  if (!canPerform(session, permission, action)) throw new Error("Acceso denegado.");
}

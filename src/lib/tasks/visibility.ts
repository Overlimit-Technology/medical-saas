import { hasPermission } from "@/lib/permissions";
import { canUseCaja, type AccessContext } from "@/lib/navigation";
import type { TaskPermission } from "./catalog";

/**
 * Quién ve cada tarea (sesión 7, legal): todas las consultas filtran por sede y además
 * se exige el permiso de la tarea. Las tareas clínicas asignadas a un profesional solo las ve él
 * (y el administrador). Funciones puras: tests en tests/tareasUnit.test.ts.
 */
export type TaskViewer = AccessContext & { userId: string };

export type VisibleTask = {
  requiredPermission: string | null;
  assignedToUserId: string | null;
  assignedRole: string | null;
  createdById: string | null;
};

const isAdmin = (ctx: AccessContext) => ctx.role === "ADMIN" || ctx.isSuperAdmin === true;

export function hasTaskPermission(ctx: AccessContext, required: string | null | undefined) {
  if (!required) return true;
  if (required === "ADMIN") return isAdmin(ctx);
  if (required === "CAJA") return canUseCaja(ctx);
  // Recepción: quien agenda sin ser Profesional (el Profesional con Agenda no recibe "confirmar citas").
  if (required === "RECEPCION") return isAdmin(ctx) || (ctx.role !== "DOCTOR" && hasPermission(ctx.role, ctx.permissions, "AGENDA", ctx.isSuperAdmin === true));
  return hasPermission(ctx.role, ctx.permissions, required as Exclude<TaskPermission, "ADMIN" | "CAJA" | "RECEPCION">, ctx.isSuperAdmin === true);
}

export function canSeeTask(ctx: TaskViewer, t: VisibleTask) {
  if (!hasTaskPermission(ctx, t.requiredPermission)) return false;
  // Clínica y personal: solo el asignado o el administrador.
  if (t.requiredPermission === "CLINICAL_VISITS" && t.assignedToUserId && t.assignedToUserId !== ctx.userId && !isAdmin(ctx)) return false;
  return true;
}

/** "Mías": asignada a mí, a mi rol, o creada por mí sin asignar. */
export function isMine(ctx: TaskViewer, t: VisibleTask) {
  if (t.assignedToUserId) return t.assignedToUserId === ctx.userId;
  if (t.assignedRole) return t.assignedRole === ctx.role || (t.assignedRole === "ADMIN" && isAdmin(ctx));
  if (t.createdById) return t.createdById === ctx.userId;
  // Automática sin asignar: es de quien tiene el permiso (ya filtrado por canSeeTask).
  return true;
}

/** Puede editar/completar/borrar: quien la ve. Borrar una automática no se permite (se cierra sola). */
export function canEditTask(ctx: TaskViewer, t: VisibleTask) {
  return canSeeTask(ctx, t);
}

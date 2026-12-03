/**
 * Quién puede usar cada panel y qué métricas ve. La Vista general de Clínica es del administrador; el
 * Inicio del CRM es de quien tiene Interesados, y solo ve los grupos de métricas de los módulos que tiene.
 */
import { CRM_EXTRA_RULE, CRM_GROUP_PERMISSION, METRIC_BY_ID, isScope, type DashboardScope } from "@/lib/dashboard/catalog";
import { hasPermission, isUserPermission } from "@/lib/permissions";
import type { SessionContext } from "@/server/auth/requireSession";

export function scopeOf(req: Request): DashboardScope {
  const v = new URL(req.url).searchParams.get("scope");
  return isScope(v) ? v : "clinica";
}

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin;
const can = (s: SessionContext, key: string) => isUserPermission(key) && hasPermission(s.role, s.permissions, key, s.isSuperAdmin);

/** Lanza "Acceso denegado" (403) si la persona no puede usar ese panel. */
export function requireDashboard(s: SessionContext, scope: DashboardScope) {
  if (scope === "clinica" ? isAdmin(s) : isAdmin(s) || can(s, "LEADS")) return;
  throw new Error("Acceso denegado: no tienes acceso a este panel.");
}

/** ¿Puede esta persona ver esta métrica en este panel? */
export function canSeeMetric(s: SessionContext, scope: DashboardScope, metric: string) {
  const def = METRIC_BY_ID.get(metric);
  if (!def) return false;
  if (scope === "clinica") return true;
  if (!(def.group in CRM_GROUP_PERMISSION) || !CRM_EXTRA_RULE(def)) return false;
  if (isAdmin(s)) return true;
  const needed = CRM_GROUP_PERMISSION[def.group];
  return needed == null || can(s, needed);
}

/** Columna de ClinicMembership donde se guarda cada panel. */
export const LAYOUT_FIELD = { clinica: "dashboardLayout", crm: "crmDashboardLayout" } as const;

import { canAccessRoute, type AccessContext } from "@/lib/navigation";
import { ELSEWHERE, SETTINGS } from "./catalog";

/** Ajustes de la clínica que no son solo de Administración: también de quien tiene el permiso en su cargo. */
const BY_PERMISSION = ["boxes", "treatments", "users", "forms", "resources", "team-vacations"];
const open = (ctx: AccessContext) => (d: { id: string; href: string }) => BY_PERMISSION.includes(d.id) && canAccessRoute(d.href.split("?")[0], ctx) === true;

/** Lo que ve en Configuración quien no administra: solo lo que de verdad puede abrir. */
export const sharedSettings = (ctx: AccessContext) => ({ settings: SETTINGS.filter(open(ctx)), elsewhere: ELSEWHERE.filter(open(ctx)) });

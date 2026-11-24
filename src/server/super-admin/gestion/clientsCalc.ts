// Reglas puras del listado y la ficha de clientes (sin base de datos): busqueda tolerante y modulos por permisos.
import { hasPermission } from "@/lib/permissions";
import { PLATFORM_MODULES } from "@/presentation/superadmin/platformConstants";
import type { ModuleRowDto } from "./dto";

export const ACCENTED = "áàäâéèëêíìïîóòöôúùüûñç";
export const PLAIN = "aaaaeeeeiiiioooouuuunc";
// Para SQL: lower() de Postgres no baja las letras con tilde si la base usa collation "C", asi que translate()
// recibe tambien las mayusculas con tilde.
export const SQL_FOLD_FROM = ACCENTED + ACCENTED.toUpperCase();
export const SQL_FOLD_TO = PLAIN + PLAIN;

/** Texto en minusculas y sin tildes, para comparar "chillán" con "Chillan". */
export function foldSearchText(value: string): string {
  let out = "";
  for (const ch of value.trim().toLowerCase()) {
    const i = ACCENTED.indexOf(ch);
    out += i >= 0 ? PLAIN[i] : ch;
  }
  return out;
}

/** RUT sin puntos, guion ni espacios ("76.555.444-3" -> "765554443"); vacio si no parece un RUT. */
export function normalizeRutQuery(value: string): string {
  const compact = value.trim().toLowerCase().replace(/[.\-\s]/g, "");
  return /^[0-9]+k?$/.test(compact) ? compact : "";
}

export type ModuleUser = { role: string | null; permissions: readonly string[] };

/**
 * Estado de cada modulo de la plataforma segun quien puede usarlo. El rol ADMIN tiene todos los permisos
 * (hasPermission), aunque su lista de permisos venga vacia, asi que cuenta para todos los modulos.
 */
export function permissionModuleRows(users: ModuleUser[]): ModuleRowDto[] {
  const admins = users.filter((u) => u.role === "ADMIN").length;
  return PLATFORM_MODULES.map((m) => {
    const count = users.filter((u) => hasPermission(u.role, u.permissions, m.key)).length;
    const others = count - admins;
    let source = "Ningún usuario con permiso";
    if (count > 0 && admins > 0) {
      source = `${admins === 1 ? "Administrador" : `${admins} administradores`} (todos los módulos)`;
      if (others > 0) source += ` + permiso de ${others} ${others === 1 ? "usuario" : "usuarios"}`;
    } else if (count > 0) {
      source = `Permiso de ${count} ${count === 1 ? "usuario" : "usuarios"}`;
    }
    return { key: m.key, label: m.label, state: count > 0 ? "ACTIVO" : "DESACTIVADO", source };
  });
}


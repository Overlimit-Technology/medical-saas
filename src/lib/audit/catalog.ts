/**
 * Catálogo del Historial de actividades (Configuración → Historial). Lo comparten el servidor (al
 * registrar y filtrar) y la pantalla (etiquetas y filtros), así que aquí no hay consultas.
 */

export const AUDIT_MODULES = ["auth", "ficha", "pipeline", "campanas", "configuracion", "usuarios", "agenda", "caja", "datos"] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

export const MODULE_LABEL: Record<AuditModule, string> = {
  auth: "Entradas a Zensya",
  ficha: "Fichas clínicas",
  pipeline: "Interesados y ventas",
  campanas: "Campañas",
  configuracion: "Configuración",
  usuarios: "Equipo y permisos",
  agenda: "Agenda",
  caja: "Caja",
  datos: "Descargas",
};

/** Acciones con nombre propio. Las que no están aquí se muestran tal cual. */
export const ACTION_LABEL: Record<string, string> = {
  login: "Entró a Zensya",
  login_failed: "No pudo entrar",
  logout: "Salió de Zensya",
  new_device: "Entró desde un equipo nuevo",
  password_changed: "Cambió su contraseña",
  record_viewed: "Abrió una ficha clínica",
  record_saved: "Guardó en una ficha clínica",
  export: "Descargó datos",
  export_denied: "No pudo descargar (clave equivocada)",
  settings_changed: "Cambió la configuración",
  permissions_changed: "Cambió permisos",
  profile_changed: "Cambió un cargo",
  user_changed: "Cambió a una persona del equipo",
  user_added: "Agregó a una persona al equipo",
  user_removed: "Sacó a una persona del equipo",
  user_restored: "Devolvió el acceso a una persona",
  campaign_created: "Creó una campaña",
  campaign_changed: "Editó una campaña",
  campaign_sent: "Envió una campaña",
  campaign_deleted: "Eliminó una campaña",
  appointment_cancelled: "Canceló una cita",
  appointment_deleted: "Eliminó una cita",
  adverse_event_reported: "Anotó un incidente",
  inventory_product_created: "Creó un producto en Inventario",
  prescription_issued: "Emitió una receta",
  prescription_voided: "Anuló una receta",
  adverse_event_updated: "Revisó o cerró un incidente",
  resource_maintenance: "Registró una mantención de equipo",
  api_key_created: "Dio acceso a otro programa",
  api_key_revoked: "Cortó el acceso de otro programa",
  api_read: "Otro programa leyó datos",
  webhook_created: "Agregó un aviso a otro programa",
  webhook_paused: "Pausó un aviso a otro programa",
  webhook_resumed: "Reactivó un aviso a otro programa",
  webhook_deleted: "Eliminó un aviso a otro programa",
  // Pipeline (vienen de la actividad de cada interesado)
  created: "Creó un interesado",
  moved: "Movió de etapa",
  converted: "Pasó a paciente",
  merged: "Juntó contactos repetidos",
  note: "Agregó una nota",
  edited: "Editó un interesado",
  archived: "Archivó un interesado",
};

export const actionLabel = (action: string) => ACTION_LABEL[action] ?? action.replace(/[._]/g, " ");

/** Eventos antiguos (solo con "event") que se pueden ubicar en un módulo por su nombre. */
export function moduleOfLegacyEvent(event: string): AuditModule | null {
  const e = event.toLowerCase();
  if (e.startsWith("clinical.")) return "ficha";
  if (e.startsWith("appointment.")) return "agenda";
  if (e.startsWith("cash.")) return "caja";
  if (e.startsWith("sesion_") || e.startsWith("auth.")) return "auth";
  if (e.includes("config") || e.startsWith("reception.layout")) return "configuracion";
  return null;
}

export type AuditRow = {
  id: string;
  at: string;
  actorId: string | null;
  actorName: string;
  module: AuditModule | null;
  action: string;
  actionLabel: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  device: string | null;
  security: boolean;
};

/** Nombre corto del navegador y sistema a partir del User-Agent, para leer sin ruido. */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} en ${os}` : browser;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** «2026-12-30» → «30 de diciembre»: lo guardado queda igual y solo cambia cómo se lee. */
export function readableSummary(text: string, today = new Date()): string {
  return text.replace(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_, y: string, m: string, d: string) =>
    `${Number(d)} de ${MONTHS[Number(m) - 1]}${Number(y) === today.getFullYear() ? "" : ` de ${y}`}`,
  );
}

/** Junta lo que la misma persona repitió seguido, para no llenar la pantalla de líneas iguales. */
export function groupRepeated<T extends Pick<AuditRow, "actorName" | "summary" | "action">>(rows: T[]): { row: T; times: number; first: T }[] {
  const out: { row: T; times: number; first: T }[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.row.actorName === row.actorName && last.row.summary === row.summary && last.row.action === row.action) {
      last.times += 1;
      last.first = row;
    } else out.push({ row, times: 1, first: row });
  }
  return out;
}

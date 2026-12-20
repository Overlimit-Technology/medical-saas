/**
 * Catálogo del Historial de actividades (Configuración → Historial). Lo comparten el servidor (al
 * registrar y filtrar) y la pantalla (etiquetas y filtros), así que aquí no hay consultas.
 */

export const AUDIT_MODULES = ["auth", "ficha", "pipeline", "campanas", "configuracion", "usuarios", "agenda", "caja", "datos"] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

export const MODULE_LABEL: Record<AuditModule, string> = {
  auth: "Inicio de sesión",
  ficha: "Fichas clínicas",
  pipeline: "Pipeline del CRM",
  campanas: "Campañas",
  configuracion: "Configuración",
  usuarios: "Usuarios y permisos",
  agenda: "Agenda",
  caja: "Caja",
  datos: "Exportaciones",
};

/** Acciones con nombre propio. Las que no están aquí se muestran tal cual. */
export const ACTION_LABEL: Record<string, string> = {
  login: "Inició sesión",
  login_failed: "Inicio de sesión fallido",
  logout: "Cerró sesión",
  new_device: "Ingreso desde equipo o IP nuevos",
  password_changed: "Cambió su contraseña",
  record_viewed: "Abrió una ficha clínica",
  record_saved: "Guardó en una ficha clínica",
  export: "Exportó datos",
  export_denied: "Exportación rechazada (PIN o contraseña)",
  settings_changed: "Cambió la configuración",
  permissions_changed: "Cambió permisos",
  profile_changed: "Cambió un perfil o cargo",
  user_changed: "Cambió un usuario",
  campaign_created: "Creó una campaña",
  campaign_changed: "Editó una campaña",
  campaign_sent: "Envió una campaña",
  campaign_deleted: "Eliminó una campaña",
  appointment_cancelled: "Canceló una cita",
  appointment_deleted: "Eliminó una cita",
  adverse_event_reported: "Notificó un evento adverso",
  inventory_product_created: "Creó un producto en Inventario",
  prescription_issued: "Emitió una receta",
  prescription_voided: "Anuló una receta",
  adverse_event_updated: "Analizó o cerró un evento adverso",
  resource_maintenance: "Registró una mantención de equipo",
  api_key_created: "Creó una llave de API",
  api_key_revoked: "Revocó una llave de API",
  api_read: "Lectura por la API",
  webhook_created: "Agregó un webhook",
  webhook_paused: "Pausó un webhook",
  webhook_resumed: "Reactivó un webhook",
  webhook_deleted: "Eliminó un webhook",
  // Pipeline (vienen de la actividad de cada interesado)
  created: "Creó un interesado",
  moved: "Movió de etapa",
  converted: "Pasó a paciente",
  merged: "Fusionó contactos",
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

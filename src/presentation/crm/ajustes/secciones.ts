/** Secciones de Configuración del CRM. Vive aparte para poder validarlas también desde las páginas del servidor. */
export const CRM_SETTINGS_SECTIONS = ["integraciones", "anuncios", "canales", "etapas", "campos", "plantillas", "ia", "asignacion", "general"] as const;

export type CrmSettingsSection = (typeof CRM_SETTINGS_SECTIONS)[number];

export function isCrmSettingsSection(value: string): value is CrmSettingsSection {
  return (CRM_SETTINGS_SECTIONS as readonly string[]).includes(value);
}

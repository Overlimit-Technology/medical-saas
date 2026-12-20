/**
 * 2.1 (a) · Cuándo una conexión de Meta quedó cortada desde el lado de Meta o de la clínica.
 * Puro: lo usan el webhook (account_update) y los envíos (error 190 de Graph).
 */

/** Eventos de account_update que dejan la cuenta de WhatsApp Business sin acceso para Zensya. */
const ACCOUNT_EVENTS: Record<string, string> = {
  PARTNER_REMOVED: "La empresa quitó a Zensya como socio en Meta.",
  PARTNER_APP_UNINSTALLED: "Se desinstaló la app de Zensya en la cuenta de Meta.",
  ACCOUNT_DELETED: "La cuenta de WhatsApp Business se eliminó.",
  ACCOUNT_OFFBOARDED: "La cuenta de WhatsApp Business se dio de baja en Meta.",
  DISABLED_UPDATE: "Meta deshabilitó la cuenta de WhatsApp Business.",
};

/** Motivo en palabras simples si el evento corta la conexión; `null` si es informativo. */
export function revocationReasonForEvent(event: string | null | undefined): string | null {
  return ACCOUNT_EVENTS[(event ?? "").trim().toUpperCase()] ?? null;
}

/** Error de Graph que significa que el token ya no sirve (vencido, revocado o con permisos retirados). */
export function isRevokedTokenError(error: { code: number | null; subcode?: number | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === 190 || error.code === 102;
}

export const REVOKED_TOKEN_REASON = "Meta rechazó el acceso: el permiso se retiró o el token venció.";

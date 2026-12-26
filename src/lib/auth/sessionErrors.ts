const SESSION_ERROR_MESSAGES = [
  "No autorizado.",
  "Clínica no seleccionada.",
  "Debes cambiar tu contraseña.",
  "Debes activar el segundo factor (2FA) para continuar.",
  "Acceso denegado.",
] as const;

export function isSessionErrorMessage(message: string) {
  return SESSION_ERROR_MESSAGES.includes(message as (typeof SESSION_ERROR_MESSAGES)[number]);
}


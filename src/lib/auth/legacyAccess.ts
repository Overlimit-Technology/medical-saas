/**
 * Cuentas marcadas con usesNewPlatform=false (interruptor del super-admin).
 * Si hay LEGACY_SOFTWARE_URL se van al software antiguo; si no, entran a la
 * plataforma nueva y se deja una advertencia en el registro (1.6: ya no hay maqueta).
 */
export type LegacyDecision = { kind: "none" } | { kind: "redirect"; url: string } | { kind: "warn" };

export function legacyDecision(
  session: object | null,
  legacyUrl: string | undefined,
): LegacyDecision {
  const payload = session as { isSuperAdmin?: unknown; usesNewPlatform?: unknown } | null;
  if (!payload || payload.isSuperAdmin === true || payload.usesNewPlatform !== false) return { kind: "none" };
  const url = legacyUrl?.trim();
  if (url && /^https?:\/\//.test(url)) return { kind: "redirect", url };
  return { kind: "warn" };
}

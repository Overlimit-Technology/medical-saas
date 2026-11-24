// URL base de la app para los enlaces que salen en correos.
// No se arma con el Host de la peticion: un Host falsificado (o un proxy) podria poner otro dominio en el correo.

function normalize(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** URL base configurada (APP_BASE_URL, o APP_PUBLIC_URL / NEXT_PUBLIC_APP_URL que ya usa la app). */
export function configuredAppBaseUrl(env: Record<string, string | undefined> = process.env): string | null {
  return normalize(env.APP_BASE_URL) ?? normalize(env.APP_PUBLIC_URL) ?? normalize(env.NEXT_PUBLIC_APP_URL);
}

/**
 * Base para enlaces de correo: la configurada; en desarrollo, si no hay, el origen de la peticion.
 * En produccion sin configuracion devuelve "" y el correo sale sin enlace (mejor que con un dominio ajeno).
 */
export function emailLinkBaseUrl(req: Request, env: Record<string, string | undefined> = process.env): string {
  const configured = configuredAppBaseUrl(env);
  if (configured) return configured;
  if (env.NODE_ENV === "production") return "";
  return new URL(req.url).origin;
}

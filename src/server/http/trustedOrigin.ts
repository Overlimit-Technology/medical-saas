const strip = (url: string) => url.replace(/\/+$/, "");

/**
 * Origen público configurado de la app, sin mirar el pedido: APP_PUBLIC_URL, NEXT_PUBLIC_APP_URL y, en Vercel,
 * el dominio de producción (o el de la vista previa). Devuelve null fuera de Vercel si no hay nada configurado.
 */
export function configuredAppOrigin(): string | null {
  const configured = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      return strip(configured);
    }
  }
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const deployment = process.env.VERCEL_URL?.trim();
  const host = process.env.VERCEL_ENV === "preview" ? deployment || production : production || deployment;
  if (host) return `https://${strip(host.replace(/^https?:\/\//, ""))}`;
  return null;
}

/**
 * Origen de la app para enlaces que llevan un secreto (restablecer contraseña, PS08).
 * Nunca se arma con la cabecera Host del pedido en producción: alguien podría pedir un enlace para otra
 * persona con un Host falso y recibir el token en su sitio. Orden: APP_PUBLIC_URL, NEXT_PUBLIC_APP_URL,
 * VERCEL_PROJECT_PRODUCTION_URL / VERCEL_URL (los fija Vercel). Fuera de producción usa el pedido.
 */
export function trustedAppOrigin(req: Request): string | null {
  const configured = configuredAppOrigin();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") return null;
  return new URL(req.url).origin;
}

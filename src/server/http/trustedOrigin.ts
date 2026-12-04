/**
 * Origen de la app para enlaces que llevan un secreto (restablecer contraseña, PS08).
 * Nunca se arma con la cabecera Host del pedido en producción: alguien podría pedir un enlace para otra
 * persona con un Host falso y recibir el token en su sitio. Orden: APP_PUBLIC_URL, NEXT_PUBLIC_APP_URL,
 * VERCEL_PROJECT_PRODUCTION_URL / VERCEL_URL (los fija Vercel). Fuera de producción usa el pedido.
 */
export function trustedAppOrigin(req: Request): string | null {
  const configured = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  if (process.env.NODE_ENV === "production") return null;
  return new URL(req.url).origin;
}

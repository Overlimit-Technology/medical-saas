import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";

// Límite por IP y tipo de acción para las rutas públicas. El contador es compartido entre instancias
// (Postgres, ver sharedRateLimit.ts); si la base no responde cae a memoria.

const LIMITS = {
  read: { windowMs: 60_000, max: 60 },
  book: { windowMs: 10 * 60_000, max: 5 },
  // F-016: «Avísame si se libera» desde la reserva online.
  waitlist: { windowMs: 10 * 60_000, max: 5 },
  assistant: { windowMs: 60_000, max: 8 },
  // Portal del paciente: ingreso, codigos por correo y verificacion.
  portalAuth: { windowMs: 10 * 60_000, max: 12 },
  // PS08: confirmar el restablecimiento de contraseña del equipo.
  staffReset: { windowMs: 10 * 60_000, max: 20 },
  // PA02/PA15: confirmar, cancelar o cambiar la hora desde un enlace firmado.
  selfService: { windowMs: 10 * 60_000, max: 20 },
  // Chat del sitio web: abrir el chat y escribir.
  webchatStart: { windowMs: 10 * 60_000, max: 6 },
  webchatSend: { windowMs: 60_000, max: 20 },
  // 1.1: aviso de vista de un formulario de captación (una por visitante y día; esto solo frena abusos).
  formView: { windowMs: 60_000, max: 30 },
} as const;

export type PublicAction = keyof typeof LIMITS;

export function clientIp(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export function isPublicRateLimited(req: Request, action: PublicAction): Promise<boolean> {
  const { windowMs, max } = LIMITS[action];
  return isRateLimitedShared(`${action}:${clientIp(req)}`, windowMs, max);
}

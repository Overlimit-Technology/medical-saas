import crypto from "crypto";

/** Sin uso, la sesión dura 8 horas. */
export const SESSION_TTL_SECONDS = 60 * 60 * 8;
/** Con uso se alarga sola, pero a las 16 horas de haber escrito la contraseña hay que escribirla de nuevo. */
export const SESSION_LIMIT_SECONDS = 60 * 60 * 16;
/** Alargarla por menos que esto no vale la pena. */
const MIN_GAIN_SECONDS = 5 * 60;

/**
 * Hasta cuándo se alarga una sesión que se está usando, o null si no hay nada que ganar.
 * Las que se abrieron antes de guardar `st` duraban siempre 8 horas: su inicio se calcula desde el vencimiento.
 */
export function renewedUntil(now: number, session: { exp: number; st?: number }, limit = Infinity) {
  const startedAt = session.st ?? session.exp - SESSION_TTL_SECONDS;
  const exp = Math.min(now + SESSION_TTL_SECONDS, startedAt + SESSION_LIMIT_SECONDS, limit);
  return exp - session.exp >= MIN_GAIN_SECONDS ? { exp, startedAt } : null;
}

type SessionPayload = {
  userId: string;
  role: string;
  isSuperAdmin?: boolean;
  permissions?: string[];
  usesNewPlatform?: boolean;
  exp: number; // epoch seconds
  /** Cuándo escribió la contraseña (epoch seconds): la sesión se alarga con el uso, pero no para siempre. */
  st?: number;
  mustChangePassword?: boolean;
  /** PS08: versión de sesión de la persona; si cambia (nueva contraseña) la cookie deja de valer. */
  sv?: number;
  /** PS06: la política exige 2FA y aún no lo activa; solo puede configurarlo. */
  mfaSetup?: boolean;
};

function base64url(input: Buffer | string) {
  const buf = typeof input === "string" ? Buffer.from(input) : input;
  return buf
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function sign(data: string, secret: string) {
  return base64url(crypto.createHmac("sha256", secret).update(data).digest());
}

/**
 * Crea el valor de cookie: "<payloadB64>.<sig>"
 * Esto NO es un JWT completo, pero cumple el objetivo MVP:
 * - Integridad (firma)
 * - Datos mínimos
 * - Expiración
 */
export function createSessionCookieValue(
  payload: SessionPayload,
  secret: string
) {
  const json = JSON.stringify(payload);
  const payloadB64 = base64url(json);
  const sig = sign(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

/** Verifica y devuelve payload si es válido y no expiró; si no, null. */
export function verifySessionCookieValue(value: string, secret: string) {
  const [payloadB64, sig] = value.split(".");
  if (!payloadB64 || !sig) return null;

  const expected = sign(payloadB64, secret);
  if (expected !== sig) return null;

  const json = Buffer.from(payloadB64.replaceAll("-", "+").replaceAll("_", "/"), "base64").toString("utf8");
  const payload = JSON.parse(json) as SessionPayload;

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp <= now) return null;

  return payload;
}

import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_TTL_SECONDS, createSessionCookieValue } from "@/lib/session";
import { signPayload, verifyPayload } from "@/server/security/signedCookie";
import { isTwoFactorRequired } from "@/server/auth/twoFactor";

/**
 * Emisión de la sesión del equipo (login normal, segundo paso 2FA, cambio de contraseña y activación del 2FA)
 * desde un solo lugar, leyendo a la persona de la base.
 *
 * PS06:
 * - `mg_mfa`: paso intermedio. La contraseña fue correcta pero falta el código; dura 5 minutos y no da acceso a nada.
 * - `mg_mfa_trust`: «Recordar este equipo 30 días». Ligado a la persona, a su versión de sesión y a la fecha
 *   en que activó el 2FA: cambiar la contraseña o reiniciar el 2FA lo invalida. No se ofrece en equipos compartidos.
 * - `mfaSetup` en la sesión: la política exige 2FA y la persona aún no lo activa; solo puede configurarlo.
 */
export const PENDING_COOKIE = "mg_mfa";
export const TRUST_COOKIE = "mg_mfa_trust";
export const DEVICE_COOKIE_NAME = "mg_device";
const PENDING_TTL_SECONDS = 5 * 60;
export const TRUST_TTL_SECONDS = 60 * 60 * 24 * 30;

const cookieBase = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
});

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("SESSION_SECRET no está definido");
  return value;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

const sessionUserSelect = {
  id: true,
  email: true,
  status: true,
  role: true,
  isSuperAdmin: true,
  permissions: true,
  usesNewPlatform: true,
  mustChangePassword: true,
  sessionVersion: true,
  totp: { select: { enabledAt: true } },
} as const;

export async function loadSessionUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: sessionUserSelect });
}
type SessionUser = NonNullable<Awaited<ReturnType<typeof loadSessionUser>>>;

/** ¿Falta configurar el 2FA que exige la política? */
export async function needsTwoFactorSetup(user: Pick<SessionUser, "id" | "role" | "isSuperAdmin" | "totp">) {
  if (user.totp?.enabledAt) return false;
  return isTwoFactorRequired({ id: user.id, role: user.role, isSuperAdmin: user.isSuperAdmin });
}

/** Escribe `mg_session` para la persona (con la versión de sesión y la marca de 2FA pendiente si corresponde). */
export async function issueStaffSession(userId: string) {
  const user = await loadSessionUser(userId);
  if (!user) throw new Error("No autorizado.");
  const mfaSetup = await needsTwoFactorSetup(user);
  const startedAt = nowSeconds();
  const exp = startedAt + SESSION_TTL_SECONDS;
  const value = createSessionCookieValue(
    {
      userId: user.id,
      role: user.role,
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions ?? [],
      usesNewPlatform: user.usesNewPlatform ?? true,
      exp,
      st: startedAt,
      mustChangePassword: user.mustChangePassword ?? false,
      sv: user.sessionVersion ?? 0,
      ...(mfaSetup ? { mfaSetup: true } : {}),
    },
    secret(),
  );
  (await cookies()).set("mg_session", value, { ...cookieBase(), expires: new Date(exp * 1000) });
  return { user, mfaSetup };
}

// ---------- Paso intermedio ----------

type PendingPayload = { u: string; sv: number; exp: number };

export async function setPendingTwoFactor(userId: string, sessionVersion: number) {
  const exp = nowSeconds() + PENDING_TTL_SECONDS;
  const value = await signPayload({ u: userId, sv: sessionVersion, exp, k: "mfa" }, secret());
  (await cookies()).set(PENDING_COOKIE, value, { ...cookieBase(), expires: new Date(exp * 1000) });
}

export async function readPendingTwoFactor(): Promise<PendingPayload | null> {
  const raw = (await cookies()).get(PENDING_COOKIE)?.value;
  const payload = await verifyPayload<{ u: string; sv: number; exp: number; k: string }>(raw, secret());
  if (!payload || payload.k !== "mfa" || typeof payload.u !== "string" || typeof payload.exp !== "number") return null;
  if (payload.exp <= nowSeconds()) return null;
  return { u: payload.u, sv: Number(payload.sv) || 0, exp: payload.exp };
}

export async function clearPendingTwoFactor() {
  (await cookies()).set(PENDING_COOKIE, "", { ...cookieBase(), expires: new Date(0) });
}

// ---------- Equipo recordado ----------

/** Un equipo con perfiles compartidos (cookie `mg_device`) nunca se recuerda. */
export async function isSharedDevice() {
  return Boolean((await cookies()).get(DEVICE_COOKIE_NAME)?.value);
}

export async function setTrustedDevice(user: { id: string; sessionVersion: number; enabledAt: Date }) {
  const exp = nowSeconds() + TRUST_TTL_SECONDS;
  const value = await signPayload(
    { u: user.id, sv: user.sessionVersion, t: Math.floor(user.enabledAt.getTime() / 1000), exp, k: "trust" },
    secret(),
  );
  (await cookies()).set(TRUST_COOKIE, value, { ...cookieBase(), expires: new Date(exp * 1000) });
}

export async function isTrustedDevice(user: { id: string; sessionVersion: number; enabledAt: Date }) {
  if (await isSharedDevice()) return false;
  const raw = (await cookies()).get(TRUST_COOKIE)?.value;
  const p = await verifyPayload<{ u: string; sv: number; t: number; exp: number; k: string }>(raw, secret());
  if (!p || p.k !== "trust" || typeof p.exp !== "number" || p.exp <= nowSeconds()) return false;
  return p.u === user.id && p.sv === user.sessionVersion && p.t === Math.floor(user.enabledAt.getTime() / 1000);
}

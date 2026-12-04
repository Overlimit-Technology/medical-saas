import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { sendEmail } from "@/server/notifications/email";
import { renderManualEmail } from "@/emails/render";
import { formatChile } from "@/lib/chileTime";

/**
 * PS07 · Límite de intentos de inicio de sesión del equipo.
 *
 * - Por cuenta: `LOGIN_MAX_FAILS` fallos (5) dentro de `LOGIN_WINDOW_MIN` (15) bloquean el ingreso
 *   `LOGIN_LOCK_MIN` minutos (15). Cuenta los fallos desde el último ingreso correcto, desbloqueo o cambio
 *   de contraseña. Se calcula por el **hash del correo**, así que un correo que no existe se bloquea igual que
 *   uno que existe y la respuesta no revela si la cuenta está registrada.
 * - Por IP: `LOGIN_IP_MAX_FAILS` fallos (30) en la misma ventana responden 429. Solo cuentan los fallos, para no
 *   frenar a una clínica entera que sale a internet por la misma IP.
 * - Los contadores viven en Postgres (`LoginAttempt`), no en memoria: la app corre en varias instancias.
 */
export type LoginLimits = { maxFails: number; windowMs: number; lockMs: number; ipMaxFails: number };

function intEnv(name: string, fallback: number) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function loginLimits(): LoginLimits {
  return {
    maxFails: intEnv("LOGIN_MAX_FAILS", 5),
    windowMs: intEnv("LOGIN_WINDOW_MIN", 15) * 60_000,
    lockMs: intEnv("LOGIN_LOCK_MIN", 15) * 60_000,
    ipMaxFails: intEnv("LOGIN_IP_MAX_FAILS", 30),
  };
}

/** Hash del correo normalizado. Con clave (SESSION_SECRET) para que la tabla no sirva de diccionario. */
export function hashLoginEmail(email: string): string {
  const pepper = process.env.SESSION_SECRET || "zensya-login";
  return createHmac("sha256", pepper).update(email.trim().toLowerCase()).digest("hex");
}

export type AttemptRow = { success: boolean; createdAt: Date };

/**
 * Regla pura: con los intentos de una cuenta (más nuevos primero), ¿hasta cuándo queda bloqueada?
 * Cuenta los fallos posteriores al último éxito dentro de la ventana; si llegan al máximo, el bloqueo
 * dura `lockMs` desde el fallo que lo completó.
 */
export function computeLock(attempts: AttemptRow[], now: Date, limits: LoginLimits): Date | null {
  const windowStart = now.getTime() - limits.windowMs - limits.lockMs;
  const fails: Date[] = [];
  for (const a of attempts) {
    if (a.createdAt.getTime() < windowStart) break;
    if (a.success) break;
    fails.push(a.createdAt);
  }
  // fails está de más nuevo a más viejo. Busca un tramo de maxFails fallos dentro de la ventana.
  for (let i = 0; i + limits.maxFails - 1 < fails.length; i++) {
    const newest = fails[i];
    const oldest = fails[i + limits.maxFails - 1];
    if (newest.getTime() - oldest.getTime() <= limits.windowMs) {
      const until = new Date(newest.getTime() + limits.lockMs);
      return until > now ? until : null;
    }
  }
  return null;
}

async function recentAttempts(emailHash: string, now: Date, limits: LoginLimits) {
  return prisma.loginAttempt.findMany({
    where: { emailHash, createdAt: { gte: new Date(now.getTime() - limits.windowMs - limits.lockMs) } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { success: true, createdAt: true },
  });
}

/** Hasta cuándo está bloqueado el ingreso con este correo (o null). */
export async function lockedUntilFor(email: string, now = new Date(), limits = loginLimits()): Promise<Date | null> {
  return computeLock(await recentAttempts(hashLoginEmail(email), now, limits), now, limits);
}

export async function isIpLimited(ip: string | null, now = new Date(), limits = loginLimits()): Promise<boolean> {
  if (!ip) return false;
  const fails = await prisma.loginAttempt.count({
    where: { ip, success: false, kind: "password", createdAt: { gte: new Date(now.getTime() - limits.windowMs) } },
  });
  return fails >= limits.ipMaxFails;
}

/**
 * Registra un intento fallido. Si con él la cuenta queda bloqueada y es de una persona del equipo, guarda
 * `User.lockedUntil`, deja el evento en el historial de cada sede y le avisa por correo.
 */
export async function registerLoginFailure(input: {
  email: string;
  ip: string | null;
  userAgent?: string | null;
  now?: Date;
  limits?: LoginLimits;
  notify?: (to: string, until: Date) => Promise<void>;
}): Promise<{ lockedUntil: Date | null }> {
  const now = input.now ?? new Date();
  const limits = input.limits ?? loginLimits();
  const emailHash = hashLoginEmail(input.email);
  await prisma.loginAttempt.create({ data: { emailHash, ip: input.ip, success: false, createdAt: now } });
  const until = computeLock(await recentAttempts(emailHash, now, limits), now, limits);
  if (!until) return { lockedUntil: null };

  const user = await prisma.user.findFirst({
    where: { email: { equals: input.email.trim(), mode: "insensitive" } },
    select: { id: true, email: true, lockedUntil: true },
  });
  // Ya estaba registrado este mismo bloqueo: no repite el aviso.
  if (user && (!user.lockedUntil || user.lockedUntil.getTime() < now.getTime())) {
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: until } });
    const clinics = await prisma.clinicMembership.findMany({ where: { userId: user.id, status: "ACTIVE" }, select: { clinicId: true } });
    await Promise.all(
      clinics.map((c) =>
        AuditService.record({
          clinicId: c.clinicId,
          actorId: user.id,
          module: "auth",
          action: "account_locked",
          security: true,
          summary: `Ingreso bloqueado hasta las ${formatChile(until, "time")} por ${limits.maxFails} intentos fallidos`,
          ip: input.ip,
          userAgent: input.userAgent ?? null,
        }),
      ),
    );
    const notify = input.notify ?? notifyLockByEmail;
    await notify(user.email, until).catch((error) => console.error("[auth] aviso de bloqueo", error instanceof Error ? error.message : error));
  }
  return { lockedUntil: until };
}

/** Un ingreso correcto reinicia el contador de la cuenta. */
export async function registerLoginSuccess(input: { email: string; ip: string | null; userId?: string }) {
  await prisma.loginAttempt.create({ data: { emailHash: hashLoginEmail(input.email), ip: input.ip, success: true } });
  await prisma.user.updateMany({
    where: input.userId ? { id: input.userId, lockedUntil: { not: null } } : { email: { equals: input.email.trim(), mode: "insensitive" }, lockedUntil: { not: null } },
    data: { lockedUntil: null },
  });
}

/** Reinicia el contador sin un ingreso (desbloqueo por Administración o contraseña nueva). */
export async function resetLoginCounter(input: { email: string; userId: string; kind: "unlock" | "reset" }) {
  await prisma.loginAttempt.create({ data: { emailHash: hashLoginEmail(input.email), ip: null, success: true, kind: input.kind } });
  await prisma.user.update({ where: { id: input.userId }, data: { lockedUntil: null } });
}

async function notifyLockByEmail(to: string, until: Date) {
  const subject = "Bloqueamos temporalmente el ingreso a tu cuenta de Zensya";
  const rendered = await renderManualEmail({
    subject,
    text: [
      `Hubo varios intentos fallidos de iniciar sesión con tu correo, así que bloqueamos el ingreso hasta las ${formatChile(until, "time")} (hora de Chile).`,
      "Si fuiste tú, espera a que termine el bloqueo o recupera tu contraseña desde la página de inicio de sesión.",
      "Si no fuiste tú, cambia tu contraseña apenas puedas y avísale a la administración de tu clínica.",
    ].join("\n\n"),
  });
  const result = await sendEmail({ origin: "", to, subject, html: rendered.html, text: rendered.text });
  if (!result.ok) throw new Error(result.error);
}

export const LOCKED_MESSAGE =
  "Por seguridad, bloqueamos el ingreso por unos minutos después de varios intentos fallidos. Espera e inténtalo de nuevo, o recupera tu contraseña.";
export const IP_LIMITED_MESSAGE = "Hay demasiados intentos de ingreso desde esta red. Espera unos minutos e inténtalo de nuevo.";

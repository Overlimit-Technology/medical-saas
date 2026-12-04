import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { AuditService } from "@/server/audit/AuditService";
import { sendEmail } from "@/server/notifications/email";
import { renderManualEmail } from "@/emails/render";
import { resetLoginCounter } from "@/server/auth/loginRateLimit";

/**
 * PS08 · Recuperación de contraseña del equipo.
 *
 * - La solicitud siempre responde igual, exista o no el correo.
 * - El enlace es de un solo uso y vence en 30 minutos; el token se guarda como hash (SHA-256).
 * - Pedir otro enlace anula los anteriores (solo vale el último).
 * - Límite: 3 solicitudes por cuenta y 10 por IP en una hora.
 * - Al cambiarla se sube `User.sessionVersion` (cierra todas las sesiones abiertas), se reinicia el contador
 *   de intentos fallidos (PS07), queda en el historial y llega el aviso «tu contraseña cambió».
 */
export const RESET_TTL_MS = 30 * 60_000;
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PER_ACCOUNT_HOUR = 3;
const MAX_PER_IP_HOUR = 10;

export const INVALID_LINK_MESSAGE = "El enlace no es válido o ya venció. Pide uno nuevo desde «¿Olvidaste tu contraseña?».";

export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newResetToken(): string {
  return randomBytes(32).toString("base64url");
}

export function passwordPolicyError(password: string): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (password.length > 200) return "La contraseña es demasiado larga.";
  return null;
}

type Mailer = (input: { to: string; subject: string; html: string; text: string }) => Promise<void>;

async function defaultMailer(input: { to: string; subject: string; html: string; text: string }) {
  const result = await sendEmail({ origin: "", ...input });
  if (!result.ok) throw new Error(result.error);
}

async function clinicsOf(userId: string) {
  const rows = await prisma.clinicMembership.findMany({ where: { userId, status: "ACTIVE" }, select: { clinicId: true } });
  return rows.map((r) => r.clinicId);
}

/** Paso 1: si el correo es de una persona activa del equipo, le envía el enlace. Nunca revela si existe. */
export async function requestPasswordReset(input: {
  email: string;
  ip: string | null;
  userAgent?: string | null;
  /** Origen público de la app (https://app.zensya.cl) para armar el enlace. */
  origin: string;
  now?: Date;
  mail?: Mailer;
}): Promise<{ sent: boolean }> {
  const now = input.now ?? new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60_000);
  const email = input.email.trim();
  if (!email) return { sent: false };

  if (input.ip) {
    const fromIp = await prisma.passwordResetToken.count({ where: { ip: input.ip, createdAt: { gte: hourAgo } } });
    if (fromIp >= MAX_PER_IP_HOUR) return { sent: false };
  }

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, status: true, profile: { select: { firstName: true } } },
  });
  if (!user || user.status !== "ACTIVE") return { sent: false };

  const recent = await prisma.passwordResetToken.count({ where: { userId: user.id, createdAt: { gte: hourAgo } } });
  if (recent >= MAX_PER_ACCOUNT_HOUR) return { sent: false };

  const token = newResetToken();
  await prisma.$transaction([
    // Solo vale el último enlace.
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: now } }),
    prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashResetToken(token), expiresAt: new Date(now.getTime() + RESET_TTL_MS), ip: input.ip, createdAt: now },
    }),
  ]);

  const link = `${input.origin.replace(/\/$/, "")}/restablecer-clave/${token}`;
  const subject = "Restablece tu contraseña de Zensya";
  const rendered = await renderManualEmail({
    subject,
    text: [
      `Hola${user.profile?.firstName ? ` ${user.profile.firstName}` : ""}:`,
      "Recibimos una solicitud para restablecer la contraseña de tu cuenta de Zensya. Abre este enlace para elegir una nueva. Sirve una sola vez y vence en 30 minutos:",
      link,
      "Si no la pediste, ignora este correo: tu contraseña no cambia.",
    ].join("\n\n"),
  });
  await (input.mail ?? defaultMailer)({ to: user.email, subject, html: rendered.html, text: rendered.text });

  await Promise.all(
    (await clinicsOf(user.id)).map((clinicId) =>
      AuditService.record({
        clinicId,
        actorId: user.id,
        module: "auth",
        action: "password_reset_requested",
        security: true,
        summary: "Pidió un enlace para restablecer su contraseña",
        ip: input.ip,
        userAgent: input.userAgent ?? null,
      }),
    ),
  );
  return { sent: true };
}

/** ¿El enlace sirve todavía? (para mostrar el formulario o el aviso de vencido, sin consumirlo). */
export async function isResetTokenUsable(token: string, now = new Date()): Promise<boolean> {
  if (!token || token.length > 200) return false;
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    select: { usedAt: true, revokedAt: true, expiresAt: true, user: { select: { status: true } } },
  });
  return Boolean(row && !row.usedAt && !row.revokedAt && row.expiresAt > now && row.user.status === "ACTIVE");
}

export class PasswordResetError extends Error {}

/** Paso 2: con el enlace válido guarda la contraseña nueva y cierra todas las sesiones de la persona. */
export async function confirmPasswordReset(input: {
  token: string;
  password: string;
  ip: string | null;
  userAgent?: string | null;
  now?: Date;
  mail?: Mailer;
}): Promise<{ userId: string }> {
  const now = input.now ?? new Date();
  const policy = passwordPolicyError(input.password);
  if (policy) throw new PasswordResetError(policy);
  if (!input.token || input.token.length > 200) throw new PasswordResetError(INVALID_LINK_MESSAGE);

  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(input.token) },
    select: { id: true, userId: true, usedAt: true, revokedAt: true, expiresAt: true, user: { select: { email: true, status: true } } },
  });
  if (!row || row.usedAt || row.revokedAt || row.expiresAt <= now || row.user.status !== "ACTIVE") {
    throw new PasswordResetError(INVALID_LINK_MESSAGE);
  }

  const passwordHash = await hashPassword(input.password);
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (consumed.count === 0) throw new PasswordResetError(INVALID_LINK_MESSAGE);
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, mustChangePassword: false, sessionVersion: { increment: 1 } },
    });
  });

  await resetLoginCounter({ email: row.user.email, userId: row.userId, kind: "reset" });
  await Promise.all(
    (await clinicsOf(row.userId)).map((clinicId) =>
      AuditService.record({
        clinicId,
        actorId: row.userId,
        module: "auth",
        action: "password_reset",
        security: true,
        summary: "Restableció su contraseña con el enlace del correo y se cerraron sus sesiones",
        ip: input.ip,
        userAgent: input.userAgent ?? null,
      }),
    ),
  );

  const subject = "Tu contraseña de Zensya cambió";
  const rendered = await renderManualEmail({
    subject,
    text: [
      "La contraseña de tu cuenta de Zensya se cambió recién y cerramos las sesiones que estaban abiertas.",
      "Si fuiste tú, no tienes que hacer nada más. Si no fuiste tú, avísale de inmediato a la administración de tu clínica.",
    ].join("\n\n"),
  });
  await (input.mail ?? defaultMailer)({ to: row.user.email, subject, html: rendered.html, text: rendered.text }).catch((error) =>
    console.error("[auth] aviso de contraseña cambiada", error instanceof Error ? error.message : error),
  );
  return { userId: row.userId };
}

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/secretBox";
import { AuditService } from "@/server/audit/AuditService";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  formatSecretForHumans,
  verifyTotp,
} from "@/server/auth/totp";

/**
 * PS06 · Segundo factor (2FA).
 *
 * - TOTP (RFC 6238) con secreto cifrado en reposo (secretBox) y ±1 paso de desfase; el mismo código no vale dos veces.
 * - 10 códigos de recuperación de un solo uso, guardados como hash scrypt; se muestran una sola vez.
 * - Política: el super-admin siempre lo necesita; Administración lo necesita si alguna de sus sedes lo exige
 *   (ClinicSettings.require2faForAdmins).
 * - El PIN clínico (XC03) no cambia.
 */
const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export class TwoFactorError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const INVALID_CODE_MESSAGE = "El código no es válido. Revisa la hora de tu teléfono o usa un código de recuperación.";

// ---------- Códigos de recuperación (hash scrypt con sal propia) ----------

export async function hashRecoveryCode(code: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(normalizeRecoveryCode(code), salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function recoveryCodeMatches(code: string, stored: string): Promise<boolean> {
  const [kind, saltB64, hashB64] = stored.split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(normalizeRecoveryCode(code), Buffer.from(saltB64, "base64"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------- Política ----------

type PolicyUser = { id: string; role: string; isSuperAdmin: boolean };

export async function isTwoFactorRequired(user: PolicyUser): Promise<boolean> {
  if (user.isSuperAdmin) return true;
  if (user.role !== "ADMIN") return false;
  const memberships = await prisma.clinicMembership.findMany({
    where: { userId: user.id, status: "ACTIVE" },
    select: { clinicId: true },
  });
  if (memberships.length === 0) return false;
  const count = await prisma.clinicSettings.count({
    where: { clinicId: { in: memberships.map((m) => m.clinicId) }, require2faForAdmins: true },
  });
  return count > 0;
}

export async function twoFactorEnabledAt(userId: string): Promise<Date | null> {
  const row = await prisma.userTotp.findUnique({ where: { userId }, select: { enabledAt: true } });
  return row?.enabledAt ?? null;
}

export async function twoFactorStatus(user: PolicyUser) {
  const [totp, recoveryLeft, required] = await Promise.all([
    prisma.userTotp.findUnique({ where: { userId: user.id }, select: { enabledAt: true } }),
    prisma.userRecoveryCode.count({ where: { userId: user.id, usedAt: null } }),
    isTwoFactorRequired(user),
  ]);
  const enabled = Boolean(totp?.enabledAt);
  return { enabled, enabledAt: totp?.enabledAt ?? null, recoveryLeft: enabled ? recoveryLeft : 0, required };
}

// ---------- Auditoría ----------

async function audit(input: {
  userId: string;
  actorId: string;
  action: string;
  summary: string;
  ip?: string | null;
  userAgent?: string | null;
}) {
  const clinics = await prisma.clinicMembership.findMany({ where: { userId: input.userId, status: "ACTIVE" }, select: { clinicId: true } });
  if (clinics.length === 0) {
    // Cuentas de plataforma sin sede: queda en el registro general.
    await AuditService.log(`auth.${input.action}`, input.actorId, input.summary);
    return;
  }
  await Promise.all(
    clinics.map(({ clinicId }) =>
      AuditService.record({
        clinicId,
        actorId: input.actorId,
        module: "auth",
        action: input.action,
        security: true,
        summary: input.summary,
        entityType: "User",
        entityId: input.userId,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      }),
    ),
  );
}

// ---------- Alta ----------

/** Paso 1 de la activación: crea (o reemplaza) un secreto pendiente y devuelve el QR y el código manual. */
export async function startTotpSetup(user: { id: string; email: string }) {
  const current = await prisma.userTotp.findUnique({ where: { userId: user.id }, select: { enabledAt: true } });
  if (current?.enabledAt) throw new TwoFactorError("El segundo factor ya está activo. Desactívalo primero si quieres cambiar de teléfono.", 409);
  const secret = generateTotpSecret();
  await prisma.userTotp.upsert({
    where: { userId: user.id },
    create: { userId: user.id, secret: encryptSecret(secret) },
    update: { secret: encryptSecret(secret), enabledAt: null, lastUsedStep: null },
  });
  const uri = otpauthUri(secret, user.email);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { manualKey: formatSecretForHumans(secret), uri, qrDataUrl };
}

async function issueRecoveryCodes(userId: string) {
  const codes = generateRecoveryCodes(10);
  const hashes = await Promise.all(codes.map((c) => hashRecoveryCode(c)));
  await prisma.$transaction([
    prisma.userRecoveryCode.deleteMany({ where: { userId } }),
    prisma.userRecoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId, codeHash })) }),
  ]);
  return codes;
}

/** Paso 2: confirma con un código de la app; activa el 2FA y entrega (una sola vez) los códigos de recuperación. */
export async function confirmTotpSetup(input: { userId: string; code: string; ip?: string | null; userAgent?: string | null; now?: Date }) {
  const row = await prisma.userTotp.findUnique({ where: { userId: input.userId } });
  if (!row) throw new TwoFactorError("Primero genera el código QR.", 400);
  if (row.enabledAt) throw new TwoFactorError("El segundo factor ya está activo.", 409);
  const secret = decryptSecret(row.secret);
  const step = secret ? verifyTotp(secret, input.code, { now: input.now }) : null;
  if (step == null) throw new TwoFactorError("El código no coincide. Revisa que la hora de tu teléfono esté bien y vuelve a intentarlo.", 400);
  const now = input.now ?? new Date();
  const updated = await prisma.userTotp.updateMany({ where: { userId: input.userId, enabledAt: null }, data: { enabledAt: now, lastUsedStep: step } });
  if (updated.count === 0) throw new TwoFactorError("El segundo factor ya está activo.", 409);
  const codes = await issueRecoveryCodes(input.userId);
  await audit({ userId: input.userId, actorId: input.userId, action: "two_factor_enabled", summary: "Activó el segundo factor (2FA)", ip: input.ip, userAgent: input.userAgent });
  return { recoveryCodes: codes };
}

// ---------- Verificación ----------

export type SecondFactorResult = { ok: true; method: "totp" | "recovery"; recoveryLeft: number } | { ok: false };

/**
 * Verifica un código de la app (6 dígitos) o un código de recuperación. Ambos son de un solo uso:
 * el paso TOTP usado se guarda y el de recuperación se marca como usado (con condición, así dos pedidos
 * simultáneos no lo aceptan dos veces).
 */
export async function verifySecondFactor(userId: string, code: string, now = new Date()): Promise<SecondFactorResult> {
  const totp = await prisma.userTotp.findUnique({ where: { userId } });
  if (!totp?.enabledAt) return { ok: false };
  const clean = (code ?? "").replace(/\s/g, "");

  if (/^\d{6}$/.test(clean)) {
    const secret = decryptSecret(totp.secret);
    const step = secret ? verifyTotp(secret, clean, { now, lastUsedStep: totp.lastUsedStep }) : null;
    if (step == null) return { ok: false };
    const claimed = await prisma.userTotp.updateMany({
      where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
      data: { lastUsedStep: step },
    });
    if (claimed.count === 0) return { ok: false };
    const recoveryLeft = await prisma.userRecoveryCode.count({ where: { userId, usedAt: null } });
    return { ok: true, method: "totp", recoveryLeft };
  }

  const normalized = normalizeRecoveryCode(clean);
  if (normalized.length !== 10) return { ok: false };
  const unused = await prisma.userRecoveryCode.findMany({ where: { userId, usedAt: null }, select: { id: true, codeHash: true } });
  for (const row of unused) {
    if (await recoveryCodeMatches(normalized, row.codeHash)) {
      const used = await prisma.userRecoveryCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
      if (used.count === 0) return { ok: false };
      return { ok: true, method: "recovery", recoveryLeft: unused.length - 1 };
    }
  }
  return { ok: false };
}

// ---------- Baja, regenerar y reinicio por Administración ----------

export async function regenerateRecoveryCodes(input: { userId: string; ip?: string | null; userAgent?: string | null }) {
  if (!(await twoFactorEnabledAt(input.userId))) throw new TwoFactorError("El segundo factor no está activo.", 400);
  const codes = await issueRecoveryCodes(input.userId);
  await audit({ userId: input.userId, actorId: input.userId, action: "two_factor_recovery_regenerated", summary: "Generó códigos de recuperación nuevos (los anteriores dejaron de servir)", ip: input.ip, userAgent: input.userAgent });
  return codes;
}

async function removeTwoFactor(userId: string) {
  await prisma.$transaction([
    prisma.userRecoveryCode.deleteMany({ where: { userId } }),
    prisma.userTotp.deleteMany({ where: { userId } }),
  ]);
}

export async function disableTwoFactor(input: { user: PolicyUser; ip?: string | null; userAgent?: string | null }) {
  if (await isTwoFactorRequired(input.user)) {
    throw new TwoFactorError("Tu cuenta debe tener el segundo factor activo. Si cambiaste de teléfono, pide a Administración que lo reinicie.", 403);
  }
  await removeTwoFactor(input.user.id);
  await audit({ userId: input.user.id, actorId: input.user.id, action: "two_factor_disabled", summary: "Desactivó el segundo factor (2FA)", ip: input.ip, userAgent: input.userAgent });
}

/** Teléfono perdido: Administración (o el super-admin) borra el 2FA de otra persona. Queda auditado. */
export async function resetTwoFactorByAdmin(input: {
  targetUserId: string;
  actorId: string;
  clinicId: string;
  targetName: string;
  ip?: string | null;
  userAgent?: string | null;
}) {
  await removeTwoFactor(input.targetUserId);
  await AuditService.record({
    clinicId: input.clinicId,
    actorId: input.actorId,
    module: "usuarios",
    action: "two_factor_reset",
    security: true,
    summary: `Reinició el segundo factor (2FA) de ${input.targetName}`,
    entityType: "User",
    entityId: input.targetUserId,
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
}

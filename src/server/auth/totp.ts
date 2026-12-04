import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * PS06 · TOTP según RFC 6238 (HMAC-SHA1, 30 s, 6 dígitos) con `crypto` de Node, sin dependencias.
 * Compatible con Google Authenticator, Microsoft Authenticator, 1Password, Authy, etc.
 */
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Pasos de tolerancia por desfase de reloj (±1 = ±30 s). */
export const TOTP_DRIFT_STEPS = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    value = ((value << 8) | buf[i]) & 0xffffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = ALPHABET.indexOf(clean[i]);
    if (idx < 0) throw new Error("Secreto TOTP inválido.");
    value = ((value << 5) | idx) & 0xffffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Secreto nuevo de 160 bits (lo que recomienda la RFC 4226), en base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(now: Date | number = Date.now()): number {
  const ms = typeof now === "number" ? now : now.getTime();
  return Math.floor(ms / 1000 / TOTP_STEP_SECONDS);
}

/** Código HOTP de un paso (RFC 4226, truncado dinámico). */
export function hotp(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function totpCode(secretBase32: string, now: Date | number = Date.now()): string {
  return hotp(secretBase32, totpStep(now));
}

function sameCode(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Verifica un código con ±1 paso de desfase. Devuelve el paso que coincidió (para guardarlo y no aceptar
 * el mismo código dos veces) o null. `lastUsedStep`: no acepta pasos iguales o anteriores al último usado.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  options: { now?: Date | number; lastUsedStep?: number | null } = {},
): number | null {
  const clean = (code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const current = totpStep(options.now ?? Date.now());
  for (let drift = -TOTP_DRIFT_STEPS; drift <= TOTP_DRIFT_STEPS; drift++) {
    const step = current + drift;
    if (options.lastUsedStep != null && step <= options.lastUsedStep) continue;
    if (sameCode(hotp(secretBase32, step), clean)) return step;
  }
  return null;
}

/** URI para la app autenticadora (el QR la codifica). */
export function otpauthUri(secretBase32: string, account: string, issuer = "Zensya"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret: secretBase32, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Secreto en grupos de 4 para escribirlo a mano. */
export function formatSecretForHumans(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, "$1 ").trim();
}

/** 10 códigos de recuperación de un solo uso, formato XXXXX-XXXXX (sin caracteres ambiguos). */
export function generateRecoveryCodes(count = 10): string[] {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    const raw = Array.from(bytes, (b) => chars[b % chars.length]).join("");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export function normalizeRecoveryCode(code: string): string {
  return (code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

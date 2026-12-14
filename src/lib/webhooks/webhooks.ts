import { createHmac } from "node:crypto";
import { isIP } from "node:net";

/** F-062 · Webhooks de salida: catálogo de eventos, firma, reintentos y direcciones prohibidas (reglas puras). */

export { WEBHOOK_EVENTS, isWebhookEvent, type WebhookEvent } from "@/lib/webhooks/events";

/** Esperas antes de cada reintento (el 1er intento es inmediato). Tras el último, el envío queda FAILED. */
export const RETRY_DELAYS_MIN = [1, 5, 30, 120, 360, 720];
export const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
/** Fallos seguidos que pausan el destino (y avisan al administrador). */
export const DISABLE_AFTER_FAILURES = 30;

export function nextRetryAt(attempts: number, now: Date): Date | null {
  const wait = RETRY_DELAYS_MIN[attempts - 1];
  return wait === undefined ? null : new Date(now.getTime() + wait * 60_000);
}

/** Cabecera Zensya-Signature: t=<unix>,v1=<hex HMAC-SHA256 de "<t>.<body>">. */
export function signPayload(secret: string, body: string, unixSeconds: number) {
  const v1 = createHmac("sha256", secret).update(`${unixSeconds}.${body}`).digest("hex");
  return `t=${unixSeconds},v1=${v1}`;
}

function ipv4Blocked(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  );
}

/** Loopback, redes privadas, link-local (metadatos de la nube), CGNAT, multicast y reservadas. */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return ipv4Blocked(ip);
  if (kind !== 6) return true;
  const v = ip.toLowerCase();
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Blocked(mapped[1]);
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || /^fe[89ab]/.test(v) || v.startsWith("ff") || v.startsWith("::ffff:") || v.startsWith("64:ff9b:");
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

/** Validación de la dirección al guardarla (la IP real se vuelve a revisar al conectar). */
export function checkWebhookUrl(raw: string, allowPrivate = false): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "La dirección no es válida." };
  }
  if (url.username || url.password) return { ok: false, error: "La dirección no puede llevar usuario ni contraseña." };
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) return { ok: false, error: "La dirección debe empezar con https://." };
  if (url.port && !["443", ""].includes(url.port) && !allowPrivate) return { ok: false, error: "Usa el puerto estándar de https (443)." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate && (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))) return { ok: false, error: "La dirección debe ser pública." };
  if (!allowPrivate && isIP(host) && isBlockedAddress(host)) return { ok: false, error: "La dirección debe ser pública." };
  if (raw.length > 500) return { ok: false, error: "La dirección es demasiado larga." };
  return { ok: true, url };
}

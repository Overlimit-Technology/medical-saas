// Reglas puras del chat del sitio web (sin red ni base de datos). Las usan el servidor y las pruebas.

export const WEBCHAT_LIMITS = {
  name: 60,
  email: 120,
  phone: 20,
  text: 1000,
  title: 40,
  greeting: 240,
  origins: 10,
} as const;

/** Quita caracteres de control y espacios de más; corta al largo indicado. */
export function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * Normaliza un dominio escrito por la clínica ("https://www.clinica.cl/contacto" → "www.clinica.cl").
 * Devuelve null si no parece un dominio.
 */
export function normalizeOrigin(value: string): string | null {
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  let host = raw;
  try {
    host = new URL(raw.includes("://") ? raw : `https://${raw}`).host;
  } catch {
    return null;
  }
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
  if (!host.includes(".") && !host.startsWith("localhost")) return null;
  return host;
}

export function normalizeOrigins(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const host = normalizeOrigin(value);
    if (host) out.add(host);
    if (out.size >= WEBCHAT_LIMITS.origins) break;
  }
  return Array.from(out);
}

/**
 * ¿Se puede usar el chat desde esta página? Sin dominios configurados se acepta cualquiera.
 * "clinica.cl" también acepta "www.clinica.cl" y otros subdominios.
 */
export function originAllowed(allowed: string[], pageOrigin: string | null): boolean {
  if (allowed.length === 0) return true;
  if (!pageOrigin) return false;
  const host = normalizeOrigin(pageOrigin);
  if (!host) return false;
  return allowed.some((item) => host === item || host.endsWith(`.${item}`));
}

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/** Datos con que el visitante abre el chat. Pide nombre y una forma de contacto, y el consentimiento. */
export function parseVisitorStart(body: unknown):
  | { ok: true; value: { name: string; email: string | null; phone: string | null } }
  | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = cleanText(b.name, WEBCHAT_LIMITS.name);
  const email = cleanText(b.email, WEBCHAT_LIMITS.email).toLowerCase() || null;
  const phone = cleanText(b.phone, WEBCHAT_LIMITS.phone).replace(/[^\d+ ]/g, "") || null;
  if (name.length < 2) return { ok: false, error: "Escribe tu nombre." };
  if (!email && !phone) return { ok: false, error: "Déjanos un correo o un teléfono para responderte." };
  if (email && !isEmail(email)) return { ok: false, error: "Revisa el correo." };
  if (phone && phone.replace(/\D/g, "").length < 8) return { ok: false, error: "Revisa el teléfono." };
  if (b.consent !== true) return { ok: false, error: "Para escribirnos debes aceptar el uso de tus datos." };
  return { ok: true, value: { name, email, phone } };
}

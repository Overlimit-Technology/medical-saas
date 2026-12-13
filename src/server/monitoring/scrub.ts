import { createHash } from "node:crypto";

/**
 * P1 #9 · Monitoreo de errores: reglas puras (se prueban sin base).
 *
 * Un error de servidor nunca debe llevar datos de pacientes al registro. Por eso:
 * - del mensaje se borran RUT, correos, teléfonos, números largos, ids y textos entre comillas;
 * - de los errores de Prisma solo queda la primera línea y el código (su mensaje completo puede traer valores);
 * - del stack quedan las primeras líneas, sin rutas absolutas del disco.
 */

const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d[\d\s-]{7,}\d/g;
const CUID = /\bc[a-z0-9]{20,30}\b/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_NUMBER = /\b\d{6,}\b/g;
const QUOTED = /(["'`])(?:(?!\1).){2,200}\1/g;
const URL_QUERY = /(https?:\/\/[^\s?#]+)[?#][^\s]*/g;

export function scrubText(text: string, max = 300): string {
  const clean = text
    .replace(URL_QUERY, "$1?…")
    .replace(EMAIL, "[correo]")
    .replace(RUT, "[rut]")
    .replace(UUID, ":id")
    .replace(CUID, ":id")
    .replace(PHONE, "[número]")
    .replace(LONG_NUMBER, "[número]")
    .replace(QUOTED, "$1…$1")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Ruta de archivo sin el disco ni la carpeta de la persona: desde src/, tests/, node_modules/… o solo el nombre. */
function shortPath(path: string) {
  const markers = ["/src/", "/tests/", "/scripts/", "/node_modules/", "/.next/", "/app/"];
  for (const marker of markers) {
    const i = path.lastIndexOf(marker);
    if (i >= 0) return path.slice(i + 1);
  }
  return path.split("/").pop() ?? path;
}

export function scrubStack(stack: string | undefined | null, lines = 8): string | null {
  if (!stack) return null;
  const frames = stack
    .split(/\r?\n/)
    .filter((line) => /^\s*at\s/.test(line))
    .slice(0, lines)
    .map((line) =>
      line
        .trim()
        .replace(/webpack-internal:\/\/\/(?:\([^)]*\)\/)?(?:\.\/)?/g, "")
        .replace(/\\/g, "/")
        .replace(/(^|[\s(])((?:[A-Za-z]:)?\/[^()\s]+)/g, (_m, lead: string, path: string) => `${lead}${shortPath(path)}`)
        .replace(/\?[^:)\s]*/g, ""),
    );
  return frames.length ? frames.join("\n") : null;
}

export type ErrorKind =
  | { report: false; status: number; message: string }
  | { report: true; status: 500 };

const UNEXPECTED_NAMES = new Set(["TypeError", "ReferenceError", "RangeError", "SyntaxError", "EvalError", "URIError"]);

/**
 * ¿Es un error del programa (se registra y responde 500 genérico) o uno de negocio (mensaje para la persona)?
 * Los errores de negocio de la app son `Error` comunes con un texto en español. Lo inesperado es un error de JS,
 * de Prisma o de un servicio caído. Devuelve null cuando no es de esta clase y la ruta decide como siempre.
 */
export function classifyUnexpected(error: unknown): ErrorKind | null {
  if (!(error instanceof Error)) return null;
  const name = error.name || error.constructor?.name || "";
  if (name.startsWith("PrismaClient")) {
    const code = (error as Error & { code?: string }).code;
    if (code === "P2002") return { report: false, status: 409, message: "Ya existe un registro con esos datos." };
    if (code === "P2025") return { report: false, status: 404, message: "No se encontró el registro." };
    return { report: true, status: 500 };
  }
  if (UNEXPECTED_NAMES.has(name)) return { report: true, status: 500 };
  if (error.message.startsWith("Invalid `prisma.")) return { report: true, status: 500 };
  return null;
}

/** Mensaje que se guarda: en Prisma, solo la primera línea útil y el código. */
export function errorSummary(error: unknown): { name: string; message: string; stack: string | null } {
  if (!(error instanceof Error)) return { name: "NoError", message: scrubText(String(error)), stack: null };
  const name = error.name || "Error";
  let message = error.message ?? "";
  if (name.startsWith("PrismaClient") || message.startsWith("Invalid `prisma.")) {
    const code = (error as Error & { code?: string }).code;
    const call = /Invalid `(prisma\.[\w.]+\(\))` invocation/.exec(message)?.[1];
    const last = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "";
    message = [code, call, last.slice(0, 160)].filter(Boolean).join(" · ");
  }
  return { name, message: scrubText(message), stack: scrubStack(error.stack) };
}

/** Agrupa repeticiones del mismo error: mismo origen, tipo, mensaje (sin números) y lugar. */
export function errorFingerprint(input: { source: string; name: string; message: string; route?: string | null; stack?: string | null }) {
  const topFrame = input.stack?.split("\n")[0]?.replace(/:\d+:\d+\)?$/, "") ?? "";
  const normalized = input.message.replace(/\d+/g, "#").slice(0, 160);
  return createHash("sha1").update([input.source, input.name, normalized, input.route ?? "", topFrame].join("|")).digest("hex").slice(0, 32);
}

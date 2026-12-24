/**
 * Ley 21.719 · Formato de la exportación de datos de un paciente (sin acceso a la base: se prueba aparte).
 *
 * - `sanitizeForExport` recorre cualquier valor, descifra los textos `enc:` con la función que recibe, quita
 *   claves de credenciales (hash, token, secreto, contraseña) y deja fechas, decimales y BigInt como texto.
 * - Lo binario no va en el JSON: se marca como omitido (los archivos se listan aparte).
 */

const SECRET_KEY = /(hash|token|secret)$|^password|^pin/i;
export const UNREADABLE = "[no se pudo descifrar]";

export type Decrypt = (value: string) => string;

export function isSecretKey(key: string) {
  return SECRET_KEY.test(key);
}

export function sanitizeForExport(value: unknown, decrypt: Decrypt): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") {
    if (!value.startsWith("enc:")) return value;
    let plain: string;
    try {
      plain = decrypt(value);
    } catch {
      return UNREADABLE;
    }
    // Varias columnas guardan un JSON cifrado (antecedentes, valores de exámenes): se exporta como estructura.
    const t = plain.trimStart();
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        return sanitizeForExport(JSON.parse(plain), decrypt);
      } catch {
        return plain;
      }
    }
    return plain;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Uint8Array || (typeof Buffer !== "undefined" && Buffer.isBuffer(value))) return "[binario omitido]";
  if (Array.isArray(value)) return value.map((item) => sanitizeForExport(item, decrypt));
  if (typeof value === "object") {
    // Prisma.Decimal y similares: tienen toFixed y toString propios.
    const maybeDecimal = value as { toFixed?: unknown; toString(): string };
    if (typeof maybeDecimal.toFixed === "function" && value.constructor?.name !== "Object") return maybeDecimal.toString();
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretKey(key)) continue;
      out[key] = sanitizeForExport(inner, decrypt);
    }
    return out;
  }
  return null;
}

export type ExportSection = { file: string; label: string; rows: unknown[]; truncated: boolean };
/** Notas de salud mental que van solo con su fecha, por quien las escribió. */
export type ReservedNotes = { area: string; author: string; authorId: string; notes: number };

export function exportFileName(patient: { firstName: string; lastName: string }, now: Date) {
  const slug = `${patient.firstName}-${patient.lastName}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  // Fecha de Chile (en-CA da AAAA-MM-DD): de noche la fecha UTC ya es la del día siguiente.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(now);
  return `datos-${slug || "paciente"}-${day}.zip`;
}

export function readmeText(input: {
  clinicName: string;
  patientName: string;
  exportedBy: string;
  now: Date;
  sections: ExportSection[];
  maxRows: number;
  reserved?: ReservedNotes[];
}) {
  const lines = [
    "EXPORTACIÓN DE DATOS DEL PACIENTE",
    "",
    `Paciente: ${input.patientName}`,
    `Centro: ${input.clinicName}`,
    `Fecha: ${input.now.toISOString()}`,
    `Exportado por: ${input.exportedBy}`,
    "",
    "Contiene los datos administrativos y clínicos que el centro guarda de esta persona, en formato JSON",
    "(legible por personas y por otros sistemas), con los textos clínicos ya descifrados. Responde al derecho",
    "de acceso y portabilidad de la Ley 21.719.",
    "",
    "No incluye: contraseñas, códigos ni enlaces de acceso (se omiten por seguridad), el contenido de los",
    "archivos e imágenes (se listan en archivos.json y se descargan desde la ficha) ni las conversaciones",
    "de WhatsApp o Instagram guardadas en el CRM.",
    "",
    ...(input.reserved?.length
      ? [
          "Notas reservadas de salud mental: van solo con su fecha. La persona las puede pedir a quien las escribió:",
          ...input.reserved.map((r) => `  ${r.author} (${r.area}): ${r.notes}`),
          "",
        ]
      : []),
    "Archivos:",
    "  paciente.json  Datos personales y de contacto",
    ...input.sections.map(
      (s) => `  ${s.file.padEnd(32)} ${s.label}: ${s.rows.length}${s.truncated ? ` (solo los primeros ${input.maxRows})` : ""}`,
    ),
    "",
    "Este archivo contiene datos sensibles de salud. Guárdalo y envíalo por un medio seguro.",
  ];
  return lines.join("\r\n");
}

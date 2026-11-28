/**
 * CSV para Contactos: leer (importar) y armar (exportar).
 * - Lee archivos de Excel en español (separados por ";") y los de Google (","), con comillas y BOM.
 * - Exporta con ";" y BOM, para que Excel en Chile lo abra con tildes y columnas bien separadas.
 */

/** Detecta el separador mirando la primera línea (fuera de comillas). */
function detectSeparator(text: string) {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  let inQuotes = false;
  const counts: Record<string, number> = { ";": 0, ",": 0, "\t": 0 };
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : ",";
}

export function parseCsv(raw: string): { headers: string[]; rows: string[][] } {
  const text = raw.replace(/^﻿/, "");
  const sep = detectSeparator(text);
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) out.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) out.push(row);
  const [headers = [], ...rows] = out;
  return { headers: headers.map((h) => h.trim()), rows };
}

export type ImportField = "name" | "firstName" | "lastName" | "phone" | "email" | "channel" | "tags" | "";

export const IMPORT_FIELDS: Array<{ key: Exclude<ImportField, "">; label: string; required?: boolean }> = [
  { key: "name", label: "Nombre completo" },
  { key: "firstName", label: "Nombre" },
  { key: "lastName", label: "Apellido" },
  { key: "phone", label: "Teléfono" },
  { key: "email", label: "Correo" },
  { key: "channel", label: "Origen" },
  { key: "tags", label: "Etiquetas" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Adivina a qué campo va cada columna por el nombre de su encabezado. */
export function guessField(header: string): ImportField {
  const h = fold(header);
  if (/^(nombre completo|nombre y apellido|full name|contacto|cliente|paciente)$/.test(h)) return "name";
  if (/^(nombre|nombres|first name|name)$/.test(h)) return h === "name" ? "name" : "firstName";
  if (/^(apellido|apellidos|last name|surname)/.test(h)) return "lastName";
  if (/(telefono|celular|movil|fono|phone|whatsapp|mobile)/.test(h)) return "phone";
  if (/(correo|email|e mail|mail)/.test(h)) return "email";
  if (/(origen|canal|fuente|source|channel)/.test(h)) return "channel";
  if (/(etiqueta|tags?|segmento|grupo)/.test(h)) return "tags";
  return "";
}

/** Origen escrito como sea ("Instagram", "IG", "Referido") → canal del CRM. */
export function guessChannel(value: string) {
  const v = fold(value);
  if (!v) return "";
  if (/(insta|^ig$)/.test(v)) return "instagram";
  if (/(whats|wsp|^wa$)/.test(v)) return "whatsapp";
  if (/(face|^fb$|meta)/.test(v)) return "facebook";
  if (/telegram/.test(v)) return "telegram";
  if (/tiktok/.test(v)) return "tiktok";
  if (/(correo|mail)/.test(v)) return "email";
  if (/(llamad|telefon|phone)/.test(v)) return "phone";
  if (/(web|sitio|google|landing)/.test(v)) return "website";
  if (/(refer|recomend|amig)/.test(v)) return "referral";
  return "other";
}

const cell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [headers.map(cell).join(";"), ...rows.map((r) => r.map((v) => cell(v === null || v === undefined ? "" : String(v))).join(";"))];
  return `﻿${lines.join("\r\n")}`;
}

export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

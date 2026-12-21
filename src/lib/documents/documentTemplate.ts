/**
 * PA07 · Documentos personalizables: catálogo de datos automáticos, tipos de documento y lectura del texto de la
 * plantilla (HTML del editor) a bloques simples que el generador de PDF dibuja. Puro: sin base ni red.
 *
 * El texto de la plantilla nunca se muestra como HTML a otra persona: se convierte a bloques y los datos del paciente
 * entran como texto plano (no pueden inyectar etiquetas). Un dato que falta queda marcado «[falta: …]».
 */

export type DocumentTemplateType = "REPORT" | "CONSENT" | "ATTENDANCE_CERTIFICATE" | "ORDER" | "BUDGET" | "PRESCRIPTION" | "GENERIC";

export const DOCUMENT_TYPE_META: Record<DocumentTemplateType, { label: string; clinical: boolean }> = {
  REPORT: { label: "Informe", clinical: true },
  CONSENT: { label: "Consentimiento", clinical: true },
  ATTENDANCE_CERTIFICATE: { label: "Certificado de asistencia", clinical: false },
  ORDER: { label: "Orden de examen", clinical: true },
  BUDGET: { label: "Presupuesto", clinical: false },
  PRESCRIPTION: { label: "Receta", clinical: true },
  GENERIC: { label: "Documento", clinical: false },
};

/** Tipos que se escriben como texto con datos automáticos (los otros siguen siendo formularios por campos). */
export const TEXT_DOCUMENT_TYPES: DocumentTemplateType[] = ["ORDER", "BUDGET", "PRESCRIPTION", "GENERIC"];

export type DocumentVariable = { key: string; label: string; example: string; group: "Paciente" | "Profesional" | "Sede" | "Fechas" | "Cita" | "Tratamiento" | "Presupuesto" | "Consulta" };

export const DOCUMENT_VARIABLES: DocumentVariable[] = [
  { key: "paciente.nombre", label: "Nombre del paciente", example: "María José Pérez Soto", group: "Paciente" },
  { key: "paciente.rut", label: "RUT del paciente", example: "12.345.678-5", group: "Paciente" },
  { key: "paciente.fecha_nacimiento", label: "Fecha de nacimiento", example: "14 de marzo de 1988", group: "Paciente" },
  { key: "paciente.edad", label: "Edad", example: "38 años", group: "Paciente" },
  { key: "paciente.telefono", label: "Teléfono del paciente", example: "+56 9 1234 5678", group: "Paciente" },
  { key: "paciente.correo", label: "Correo del paciente", example: "maria@correo.cl", group: "Paciente" },
  { key: "paciente.direccion", label: "Dirección del paciente", example: "Av. Brasil 1234, Antofagasta", group: "Paciente" },
  { key: "profesional.nombre", label: "Nombre del profesional", example: "Dra. Camila Rojas", group: "Profesional" },
  { key: "profesional.rut", label: "RUT del profesional", example: "15.678.901-2", group: "Profesional" },
  { key: "profesional.especialidad", label: "Especialidad", example: "Kinesiología", group: "Profesional" },
  { key: "sede.nombre", label: "Nombre de la sede", example: "Centro Médico Norte", group: "Sede" },
  { key: "sede.direccion", label: "Dirección de la sede", example: "Calle Prat 456, Antofagasta", group: "Sede" },
  { key: "sede.telefono", label: "Teléfono de la sede", example: "+56 55 212 3456", group: "Sede" },
  { key: "sede.correo", label: "Correo de la sede", example: "contacto@clinica.cl", group: "Sede" },
  { key: "fecha", label: "Fecha de hoy", example: "4 de diciembre de 2026", group: "Fechas" },
  { key: "cita.fecha", label: "Fecha de la cita", example: "3 de diciembre de 2026", group: "Cita" },
  { key: "cita.hora", label: "Hora de la cita", example: "10:30", group: "Cita" },
  { key: "tratamiento.nombre", label: "Nombre del tratamiento", example: "Plan de rehabilitación lumbar", group: "Tratamiento" },
  { key: "tratamiento.detalle", label: "Detalle con precios", example: "Sesión de kinesiología · $25.000", group: "Tratamiento" },
  { key: "tratamiento.total", label: "Total del tratamiento", example: "$250.000", group: "Tratamiento" },
  // GC08: solo se llenan en los presupuestos.
  { key: "presupuesto.numero", label: "Número del presupuesto", example: "N.º 12", group: "Presupuesto" },
  { key: "presupuesto.total", label: "Total del presupuesto", example: "$480.000", group: "Presupuesto" },
  { key: "presupuesto.vigencia", label: "Válido hasta", example: "4 de enero de 2027", group: "Presupuesto" },
  { key: "presupuesto.condiciones", label: "Condiciones de pago", example: "50 % al inicio y 50 % al terminar", group: "Presupuesto" },
  // 4.1: en la receta emitida desde la consulta se reemplaza por la tabla de medicamentos.
  { key: "consulta.receta", label: "Receta (tabla de medicamentos)", example: "1. Paracetamol 500 mg comprimidos: 1 comprimido cada 8 horas por 5 días, vía oral.", group: "Consulta" },
  { key: "consulta.indicaciones", label: "Indicaciones generales de la receta", example: "Reposo relativo 48 horas. Control en 7 días.", group: "Consulta" },
  { key: "consulta.diagnostico", label: "Diagnóstico de la consulta", example: "Lumbago agudo", group: "Consulta" },
];

const KNOWN = new Set(DOCUMENT_VARIABLES.map((v) => v.key));
const LABEL = new Map(DOCUMENT_VARIABLES.map((v) => [v.key, v.label]));
export const variableLabel = (key: string) => LABEL.get(key) ?? key;

const VARIABLE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/** Datos usados en el texto (en orden de aparición, sin repetir). */
export function templateVariables(html: string): string[] {
  const out: string[] = [];
  for (const m of Array.from(html.matchAll(VARIABLE))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Datos que no existen en el catálogo (se marcan antes de guardar). */
export function unknownVariables(html: string): string[] {
  return templateVariables(html).filter((k) => !KNOWN.has(k));
}

// ── Lectura del HTML del editor ──────────────────────────────────────────────────────────────────────────────────

export type Run = { text: string; bold: boolean; italic: boolean; variable?: string };
/** F-007 · Fila de una tabla: celdas con su texto (con negrita, cursiva y datos). `header` = fila de títulos. */
export type TableRow = { header: boolean; cells: Run[][] };
export type Block =
  | { kind: "p" | "h2" | "h3"; align: "left" | "center" | "right"; runs: Run[] }
  | { kind: "li"; align: "left" | "center" | "right"; runs: Run[]; marker: string; depth: number }
  | { kind: "table"; rows: TableRow[] }
  | { kind: "pagebreak" };

/** Texto de los bloques con texto (sin tablas ni saltos), para quien solo busca un dato. */
export const blockRuns = (b: Block): Run[] => (b.kind === "table" ? b.rows.flatMap((r) => r.cells.flat()) : b.kind === "pagebreak" ? [] : b.runs);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

function alignOf(tag: string): "left" | "center" | "right" {
  const m = /text-align:\s*(left|center|right)/i.exec(tag);
  return (m?.[1]?.toLowerCase() as "left" | "center" | "right") ?? "left";
}

/**
 * Convierte el HTML del editor (párrafos, títulos, listas, tablas, negrita, cursiva, saltos de línea, línea
 * horizontal = salto de página y etiquetas de dato) en bloques. Cualquier otra etiqueta se ignora y se conserva su
 * texto. En una tabla, cada celda junta sus párrafos con saltos de línea; una fila con celdas <th> es de títulos.
 */
export function parseTemplateHtml(html: string): Block[] {
  const blocks: Block[] = [];
  const lists: { ordered: boolean; n: number }[] = [];
  let current: Extract<Block, { runs: Run[] }> | null = null;
  let bold = 0;
  let italic = 0;
  let inVariable: string | null = null;
  let table: Extract<Block, { kind: "table" }> | null = null;
  let cell: Run[] | null = null;

  const ensure = () => {
    if (!current) {
      current = { kind: "p", align: "left", runs: [] };
      blocks.push(current);
    }
    return current;
  };
  const close = () => {
    current = null;
  };
  const push = (text: string, variable?: string) => {
    if (!text && !variable) return;
    if (cell) {
      cell.push({ text, bold: bold > 0, italic: italic > 0, ...(variable ? { variable } : {}) });
      return;
    }
    if (table) return; // texto suelto entre filas (espacios del HTML)
    const block = ensure();
    block.runs.push({ text, bold: bold > 0, italic: italic > 0, ...(variable ? { variable } : {}) });
  };
  const pushText = (raw: string) => {
    const text = decodeEntities(raw.replace(/\s+/g, " "));
    if (!text.trim() && !current) return;
    // {{dato}} escrito a mano (sin etiqueta del editor) también cuenta.
    let last = 0;
    for (const m of Array.from(text.matchAll(VARIABLE))) {
      push(text.slice(last, m.index));
      push("", m[1]);
      last = (m.index ?? 0) + m[0].length;
    }
    push(text.slice(last));
  };

  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  for (const m of Array.from(html.matchAll(re))) {
    if (m[3] !== undefined) {
      if (inVariable === null) pushText(m[3]);
      continue;
    }
    const closing = m[0].startsWith("</");
    const tag = m[1].toLowerCase();
    const attrs = m[2] ?? "";
    if (tag === "span" && !closing && /data-variable=/.test(attrs)) {
      const key = /data-variable="([^"]*)"/.exec(attrs)?.[1] ?? "";
      if (key) {
        push("", key);
        inVariable = key;
      }
      continue;
    }
    if (tag === "span" && closing && inVariable !== null) {
      inVariable = null;
      continue;
    }
    if (inVariable !== null) continue;
    // Tablas: <table>, <tr>, <th>/<td>; dentro de una celda los párrafos y listas son solo saltos de línea.
    if (tag === "table") {
      close();
      cell = null;
      if (closing) table = null;
      else {
        table = { kind: "table", rows: [] };
        blocks.push(table);
      }
      continue;
    }
    if (table && tag === "tr") {
      cell = null;
      if (!closing) table.rows.push({ header: false, cells: [] });
      continue;
    }
    if (table && (tag === "td" || tag === "th")) {
      if (closing) cell = null;
      else {
        if (!table.rows.length) table.rows.push({ header: false, cells: [] });
        const row = table.rows[table.rows.length - 1];
        cell = [];
        row.cells.push(cell);
        if (tag === "th") row.header = row.cells.length === 1 ? true : row.header;
        else row.header = false;
      }
      continue;
    }
    if (cell && ["p", "h1", "h2", "h3", "h4", "div", "blockquote", "li", "ul", "ol"].includes(tag)) {
      if (!closing && cell.some((r) => r.text.trim() || r.variable)) push("\n");
      continue;
    }
    if (table && !cell && !["strong", "b", "em", "i"].includes(tag)) continue;
    switch (tag) {
      case "strong":
      case "b":
        bold += closing ? -1 : 1;
        bold = Math.max(0, bold);
        break;
      case "em":
      case "i":
        italic += closing ? -1 : 1;
        italic = Math.max(0, italic);
        break;
      case "br":
        push("\n");
        break;
      case "hr":
        close();
        blocks.push({ kind: "pagebreak" });
        break;
      case "ul":
      case "ol":
        close();
        if (closing) lists.pop();
        else lists.push({ ordered: tag === "ol", n: Number(/start="(\d+)"/.exec(attrs)?.[1] ?? 1) - 1 });
        break;
      case "li":
        close();
        if (!closing) {
          const list = lists[lists.length - 1];
          if (list) list.n += 1;
          current = { kind: "li", align: "left", runs: [], marker: list?.ordered ? `${list.n}.` : "-", depth: Math.max(0, lists.length - 1) };
          blocks.push(current);
        }
        break;
      case "p":
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "div":
      case "blockquote":
        if (closing) {
          if (current?.kind !== "li") close();
        } else if (current?.kind === "li" && current.runs.length === 0) {
          // <li><p>…</p></li>: el párrafo es el contenido del ítem.
        } else {
          if (current?.kind === "li") push("\n");
          else {
            const kind = tag === "h1" || tag === "h2" ? "h2" : tag === "h3" || tag === "h4" ? "h3" : "p";
            current = { kind, align: alignOf(attrs), runs: [] };
            blocks.push(current);
          }
        }
        break;
      default:
        break;
    }
  }
  // Quita párrafos vacíos al final.
  while (blocks.length) {
    const last = blocks[blocks.length - 1];
    if (last.kind === "table" ? !last.rows.some((r) => r.cells.length) : last.kind !== "pagebreak" && !last.runs.some((r) => r.variable || r.text.trim())) blocks.pop();
    else break;
  }
  return blocks;
}

/** Reemplaza los datos por sus valores (texto plano). Lo que falta queda «[falta: …]» y se informa. */
export function fillBlocks(blocks: Block[], values: Record<string, string | null | undefined>): { blocks: Block[]; missing: string[] } {
  const missing: string[] = [];
  const fill = (r: Run): Run => {
    if (!r.variable) return r;
    const value = values[r.variable];
    if (value === undefined || value === null || !String(value).trim()) {
      if (!missing.includes(r.variable)) missing.push(r.variable);
      return { text: `[falta: ${variableLabel(r.variable)}]`, bold: r.bold, italic: r.italic };
    }
    return { text: String(value), bold: r.bold, italic: r.italic };
  };
  const out = blocks.map((b): Block => {
    if (b.kind === "pagebreak") return b;
    if (b.kind === "table") return { ...b, rows: b.rows.map((row) => ({ ...row, cells: row.cells.map((c) => c.map(fill)) })) };
    return { ...b, runs: b.runs.map(fill) };
  });
  return { blocks: out, missing };
}

/** Equivalentes legibles para lo que la fuente del PDF no tiene. En una receta, «≥ 5 mg» no puede quedar «5 mg». */
const PDF_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[‘’‚′`]/g, "'"],
  [/[“”„″]/g, '"'],
  [/[‐‑‒–—―−]/g, "-"],
  [/[•●▪◦‣∙]/g, "·"],
  [/…/g, "..."],
  [/€/g, "EUR"],
  [/[\u00a0\u2007\u202f\u2002\u2003\u2009\u200a]/g, " "],
  [/[\u200b-\u200d\u2060\ufeff]/g, ""],
  // Medidas y símbolos clínicos.
  [/μ/g, "µ"],
  [/≥/g, ">="],
  [/≤/g, "<="],
  [/≠/g, "distinto de"],
  [/≈/g, "aprox."],
  [/[→⇒➔]/g, "->"],
  [/[←⇐]/g, "<-"],
  [/↑/g, "(sube)"],
  [/↓/g, "(baja)"],
  [/[✓✔☑]/g, "(sí)"],
  [/[✗✘☒]/g, "(no)"],
  [/™/g, "(TM)"],
  [/‰/g, " por mil"],
  [/№/g, "N.º"],
  [/ℓ/g, "l"],
  [/ł/g, "l"],
  [/Ł/g, "L"],
  [/đ/g, "d"],
  [/Đ/g, "D"],
  [/œ/g, "oe"],
  [/Œ/g, "OE"],
  [/ı/g, "i"],
  [/[⁰]/g, "º"],
];

/**
 * Las fuentes estándar del PDF usan la codificación Latin-1 (cubre ñ, tildes, ¿, ¡, ü, º, ±, µ, ½). Lo que queda
 * fuera se cambia por un equivalente legible: comillas y rayas simples, «>=» por «≥», «µ» por «μ», y las letras con
 * otros acentos (č, ő, ș) por su letra base. Solo se borra lo que no tiene equivalente (emojis, otros alfabetos).
 */
/** Letras griegas que se usan como símbolo («β-bloqueador», «Δ peso»): solo se cambian si están solas, no dentro de una palabra en griego. */
const GREEK_SYMBOLS: Record<string, string> = { "α": "alfa", "β": "beta", "γ": "gamma", "δ": "delta", "Δ": "delta", "κ": "kappa", "λ": "lambda", "Ω": "ohm", "ω": "omega" };
const isGreek = (ch: string | undefined) => Boolean(ch && ch >= "\u0370" && ch <= "\u03ff");

export function pdfSafe(text: string): string {
  let out = text;
  for (const [re, to] of PDF_REPLACEMENTS) out = out.replace(re, to);
  out = out.replace(/[αβγδΔκλΩω]/g, (ch, at: number, all: string) => (isGreek(all[at - 1]) || isGreek(all[at + 1]) ? ch : GREEK_SYMBOLS[ch]));
  // Letras latinas con acentos fuera de Latin-1: se separa el acento y se deja la letra (á, ñ, ü siguen intactas).
  out = out.replace(/[^\n -~¡-ÿ]/g, (ch) => {
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (base && base !== ch && /^[\n -~¡-ÿ]+$/.test(base)) return base;
    return "";
  });
  return out;
}

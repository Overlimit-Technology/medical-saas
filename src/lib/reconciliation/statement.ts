/**
 * 3.4 · Lectura de cartolas y liquidaciones de máquinas de tarjeta (CSV o Excel) sin dependencias nuevas.
 * Los formatos de Transbank, Getnet, BCI y Klap no tienen especificación pública: los predefinidos buscan los
 * nombres de columna más comunes (sin tildes ni mayúsculas) y el asistente permite mapear cualquier otro archivo.
 */
import { unzipSync, strFromU8 } from "fflate";

export type DateOrder = "DMY" | "YMD" | "MDY";
/** Cada campo es una lista de nombres de columna posibles (el primero que exista gana). */
export type ColumnMapping = {
  date: string[];
  time?: string[] | null;
  amount: string[];
  authCode?: string[] | null;
  last4?: string[] | null;
  dateOrder: DateOrder;
};
export type PresetKey = "transbank" | "getnet" | "bci" | "klap";

export const PRESETS: Record<PresetKey, { label: string; mapping: ColumnMapping; markers: string[] }> = {
  transbank: {
    label: "Transbank",
    markers: ["fecha venta", "monto venta", "codigo autorizacion venta", "tipo de venta"],
    mapping: {
      date: ["fecha venta", "fecha de venta", "fecha transaccion", "fecha"],
      time: ["hora venta", "hora de venta", "hora transaccion", "hora"],
      amount: ["monto venta", "monto de venta", "monto transaccion", "monto"],
      authCode: ["codigo autorizacion venta", "codigo autorizacion", "codigo de autorizacion", "cod autorizacion"],
      last4: ["numero tarjeta", "n tarjeta", "tarjeta"],
      dateOrder: "DMY",
    },
  },
  getnet: {
    label: "Getnet",
    markers: ["importe", "fecha transaccion", "terminal", "id transaccion"],
    mapping: {
      date: ["fecha transaccion", "fecha de transaccion", "fecha"],
      time: ["hora transaccion", "hora de transaccion", "hora"],
      amount: ["importe", "monto transaccion", "monto"],
      authCode: ["autorizacion", "codigo autorizacion", "cod autorizacion"],
      last4: ["ultimos 4 digitos", "tarjeta", "pan"],
      dateOrder: "DMY",
    },
  },
  bci: {
    label: "BCI",
    markers: ["fecha operacion", "monto operacion", "codigo aut"],
    mapping: {
      date: ["fecha operacion", "fecha de operacion", "fecha"],
      time: ["hora operacion", "hora de operacion", "hora"],
      amount: ["monto operacion", "monto de operacion", "monto"],
      authCode: ["codigo aut", "codigo autorizacion", "autorizacion"],
      last4: ["4 ultimos digitos", "ultimos digitos", "tarjeta"],
      dateOrder: "DMY",
    },
  },
  klap: {
    label: "Klap",
    markers: ["fecha y hora", "monto bruto", "monto neto"],
    mapping: {
      date: ["fecha y hora", "fecha hora", "fecha"],
      time: null,
      amount: ["monto bruto", "monto"],
      authCode: ["codigo de autorizacion", "codigo autorizacion", "autorizacion"],
      last4: ["ultimos 4", "ultimos 4 digitos", "tarjeta"],
      dateOrder: "DMY",
    },
  },
};

export type StatementRow = { date: string; time: string | null; amount: number; authCode: string | null; last4: string | null; raw: Record<string, string> };

export const normHeader = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[°º#.:_\-/()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------------------
// Archivos → tabla de texto
// ---------------------------------------------------------------------------

/** CSV con «,» «;» o tabulador (se detecta en la primera línea), comillas dobles y BOM. */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", ",", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  const delimiter = counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some((v) => v !== ""));
}

const xmlText = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const colIndex = (ref: string) => {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Primera hoja de un .xlsx como tabla de texto. Las fechas de Excel quedan como número de serie (se convierten al normalizar). */
export function readXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, { filter: (f) => f.name === "xl/sharedStrings.xml" || f.name === "xl/workbook.xml" || f.name.startsWith("xl/worksheets/sheet") || f.name === "xl/_rels/workbook.xml.rels" });
  const shared: string[] = [];
  const ss = files["xl/sharedStrings.xml"];
  if (ss) for (const m of Array.from(strFromU8(ss).matchAll(/<si>([\s\S]*?)<\/si>/g))) shared.push(xmlText(m[1]));
  const sheetName = Object.keys(files)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]))[0];
  if (!sheetName) throw new Error("El Excel no tiene hojas.");
  const xml = strFromU8(files[sheetName]);
  const rows: string[][] = [];
  for (const r of Array.from(xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g))) {
    const row: string[] = [];
    for (const c of Array.from(r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g))) {
      const attrs = c[1];
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="([^"]+)"/)?.[1];
      const body = c[2] ?? "";
      let value = "";
      if (type === "s") value = shared[Number(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? -1)] ?? "";
      else if (type === "inlineStr") value = xmlText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "");
      else value = xmlText(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "");
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push("");
      row[idx] = value.trim();
    }
    if (row.some((v) => v !== "")) rows.push(row);
  }
  return rows;
}

/** Detecta Excel por la firma ZIP; si no, lo lee como texto (UTF-8, o Latin-1 si trae caracteres inválidos). */
export function readStatementFile(bytes: Uint8Array): string[][] {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("\uFFFD")) text = new TextDecoder("latin1").decode(bytes);
  return parseDelimited(text);
}

// ---------------------------------------------------------------------------
// Tabla → filas normalizadas
// ---------------------------------------------------------------------------

/** La fila de encabezados es la primera (de las 15 primeras) que tiene una columna de fecha y otra de monto. */
export function findHeaderRow(table: string[][]): number {
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const h = table[i].map(normHeader);
    if (h.some((x) => x.includes("fecha")) && h.some((x) => x.includes("monto") || x.includes("importe"))) return i;
  }
  return 0;
}

/** El formato predefinido que más columnas reconoce (y sus marcas propias), o null. */
export function detectPreset(headers: string[]): PresetKey | null {
  const h = new Set(headers.map(normHeader));
  let best: { key: PresetKey; score: number } | null = null;
  for (const key of Object.keys(PRESETS) as PresetKey[]) {
    const p = PRESETS[key];
    const markers = p.markers.filter((m) => h.has(m)).length;
    if (!markers) continue;
    const score = markers * 10 + (["date", "amount", "authCode", "last4", "time"] as const).filter((f) => (p.mapping[f] ?? []).some((c) => h.has(c))).length;
    if (!best || score > best.score) best = { key, score };
  }
  return best?.key ?? null;
}

const pick = (headers: string[], candidates: string[] | null | undefined) => {
  if (!candidates?.length) return -1;
  const h = headers.map(normHeader);
  for (const c of candidates) {
    const i = h.indexOf(normHeader(c));
    if (i >= 0) return i;
  }
  return -1;
};

/** «$25.000», «25000», «25.000,00», «-1.500» → entero en pesos (null si no es monto). */
export function parseAmount(value: string): number | null {
  const v = value.replace(/\s|\$|CLP/gi, "");
  if (!v) return null;
  let n: number;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) n = Number(v.replace(/\./g, "").replace(",", "."));
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) n = Number(v.replace(/,/g, ""));
  else if (/^-?\d+,\d{1,2}$/.test(v)) n = Number(v.replace(",", "."));
  else if (/^-?\d+(\.\d+)?$/.test(v)) n = Number(v);
  else return null;
  return Number.isFinite(n) ? Math.round(n) : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Fecha (y hora, si viene en la misma celda o aparte) → «YYYY-MM-DD» y «HH:MM» en hora local de la máquina (Chile). */
export function parseDateTime(dateValue: string, timeValue: string | null, order: DateOrder): { date: string; time: string | null } | null {
  const d = dateValue.trim();
  let date: string | null = null;
  let time: string | null = null;
  const serial = /^\d{5}(\.\d+)?$/.test(d) ? Number(d) : null;
  if (serial !== null) {
    // Número de serie de Excel (días desde 1899-12-30); la fracción es la hora.
    const ms = Math.round((serial - 25569) * 86_400_000);
    const t = new Date(ms);
    date = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    if (serial % 1) time = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
  } else {
    const m = d.match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?/);
    if (!m) return null;
    const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
    let y: number, mo: number, da: number;
    if (m[1].length === 4) [y, mo, da] = [a, b, c];
    else if (order === "MDY") [mo, da, y] = [a, b, c];
    else [da, mo, y] = [a, b, c];
    if (y < 100) y += 2000;
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    date = `${y}-${pad(mo)}-${pad(da)}`;
    if (m[4]) time = `${pad(Number(m[4]))}:${m[5]}`;
  }
  const tv = timeValue?.trim();
  if (tv) {
    const ts = /^0?\.\d+$|^0$/.test(tv) ? Number(tv) : null;
    if (ts !== null) {
      const minutes = Math.round(ts * 1440);
      time = `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
    } else {
      const tm = tv.match(/^(\d{1,2}):(\d{2})/);
      if (tm) time = `${pad(Number(tm[1]))}:${tm[2]}`;
    }
  }
  return { date, time };
}

const digits = (v: string | undefined, keep: number) => {
  const only = (v ?? "").replace(/\D/g, "");
  return only ? only.slice(-keep) : null;
};

/** Aplica el mapeo: devuelve las filas válidas (ventas aprobadas con monto positivo) y cuántas se saltaron. */
export function normalizeStatement(table: string[][], mapping: ColumnMapping): { headers: string[]; rows: StatementRow[]; skipped: number; missing: string[] } {
  const hi = findHeaderRow(table);
  const headers = table[hi] ?? [];
  const idx = {
    date: pick(headers, mapping.date),
    time: pick(headers, mapping.time),
    amount: pick(headers, mapping.amount),
    authCode: pick(headers, mapping.authCode),
    last4: pick(headers, mapping.last4),
  };
  const missing = [idx.date < 0 ? "fecha" : null, idx.amount < 0 ? "monto" : null].filter((x): x is string => Boolean(x));
  if (missing.length) return { headers, rows: [], skipped: 0, missing };
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (const line of table.slice(hi + 1)) {
    const when = parseDateTime(line[idx.date] ?? "", idx.time >= 0 ? line[idx.time] ?? null : null, mapping.dateOrder);
    const amount = parseAmount(line[idx.amount] ?? "");
    if (!when || amount === null || amount <= 0) {
      skipped++;
      continue;
    }
    const raw: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) raw[h] = line[i] ?? "";
    });
    rows.push({ date: when.date, time: when.time, amount, authCode: idx.authCode >= 0 ? (line[idx.authCode] ?? "").replace(/\s/g, "") || null : null, last4: idx.last4 >= 0 ? digits(line[idx.last4], 4) : null, raw });
  }
  return { headers, rows, skipped, missing };
}

/** Huella para no importar dos veces la misma venta (misma máquina, fecha, hora, monto y autorización). */
export const rowFingerprint = (machine: string, r: Pick<StatementRow, "date" | "time" | "amount" | "authCode">) =>
  [normHeader(machine), r.date, r.time ?? "", r.amount, (r.authCode ?? "").toUpperCase()].join("|");

/** Mapeo armado por el asistente (una columna por campo). */
export function customMapping(input: { date: string; time?: string | null; amount: string; authCode?: string | null; last4?: string | null; dateOrder?: DateOrder }): ColumnMapping {
  return {
    date: [input.date],
    time: input.time ? [input.time] : null,
    amount: [input.amount],
    authCode: input.authCode ? [input.authCode] : null,
    last4: input.last4 ? [input.last4] : null,
    dateOrder: input.dateOrder ?? "DMY",
  };
}

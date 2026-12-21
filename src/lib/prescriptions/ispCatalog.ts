/**
 * 4.1 · Vademécum a partir del registro sanitario del ISP (reglas puras: lectura del archivo y búsqueda).
 * El ISP publica los productos farmacéuticos registrados (registro, nombre, titular, principio activo, forma,
 * condición de venta, estado). Los nombres de columna cambian entre versiones del archivo: se aceptan alias.
 */

export type SaleCondition = "DIRECTA" | "RECETA" | "RETENIDA" | "CHEQUE" | "DESCONOCIDA";

export type MedicationRow = {
  ispRegistry: string;
  brandName: string;
  activeIngredient: string;
  form: string | null;
  strength: string | null;
  saleCondition: SaleCondition;
  holder: string | null;
  active: boolean;
};

export const SALE_CONDITION_LABEL: Record<SaleCondition, string> = {
  DIRECTA: "Venta directa",
  RECETA: "Receta médica",
  RETENIDA: "Receta retenida",
  CHEQUE: "Receta cheque",
  DESCONOCIDA: "Sin dato",
};

/** Receta retenida o receta cheque: requieren el formulario oficial y no se emiten desde Zensya. */
export const needsOfficialForm = (c: SaleCondition | string | null | undefined) => c === "RETENIDA" || c === "CHEQUE";

export const normText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9%./ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function classifySaleCondition(raw: string | null | undefined): SaleCondition {
  const t = normText(raw ?? "");
  if (!t) return "DESCONOCIDA";
  if (t.includes("cheque")) return "CHEQUE";
  if (t.includes("retenid")) return "RETENIDA";
  if (t.includes("directa") || t === "vd" || t.includes("libre")) return "DIRECTA";
  if (t.includes("receta") || t === "r" || t === "rm") return "RECETA";
  return "DESCONOCIDA";
}

const ALIASES: Record<keyof Omit<MedicationRow, "saleCondition" | "active"> | "saleCondition" | "status", string[]> = {
  ispRegistry: ["registro", "n registro", "numero registro", "registro sanitario", "reg isp", "nro registro"],
  brandName: ["nombre", "nombre producto", "producto", "nombre comercial", "denominacion"],
  activeIngredient: ["principio activo", "principios activos", "p activo", "composicion", "dci"],
  form: ["forma farmaceutica", "forma", "presentacion farmaceutica"],
  strength: ["concentracion", "dosis", "potencia"],
  holder: ["titular", "empresa", "laboratorio", "fabricante"],
  saleCondition: ["condicion de venta", "condicion venta", "tipo de venta", "venta"],
  status: ["estado", "estado registro", "vigencia"],
};

const headerKey = (h: string) => normText(h).replace(/[./]/g, " ").replace(/\s+/g, " ").trim();

/** Qué columna del archivo corresponde a cada campo (o -1 si no viene). */
export function mapColumns(headers: string[]): Record<keyof typeof ALIASES, number> {
  const keys = headers.map(headerKey);
  const out = {} as Record<keyof typeof ALIASES, number>;
  for (const [field, aliases] of Object.entries(ALIASES) as Array<[keyof typeof ALIASES, string[]]>) {
    let idx = keys.findIndex((k) => aliases.includes(k));
    if (idx < 0) idx = keys.findIndex((k) => aliases.some((a) => k.startsWith(a)));
    out[field] = idx;
  }
  return out;
}

/** Concentración escrita dentro del nombre o del principio activo («Paracetamol 500 mg»). */
export function extractStrength(text: string): string | null {
  const m = /(\d+(?:[.,]\d+)?\s*(?:mg|g|mcg|µg|ug|ui|u\.i\.|ml|%)(?:\s*\/\s*\d*(?:[.,]\d+)?\s*(?:ml|g|dosis|h))?)/i.exec(text);
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

export function toMedicationRows(headers: string[], rows: string[][]): { rows: MedicationRow[]; skipped: number; missing: string[] } {
  const col = mapColumns(headers);
  const missing = (["ispRegistry", "brandName", "activeIngredient"] as const).filter((k) => col[k] < 0);
  if (missing.length) return { rows: [], skipped: rows.length, missing };
  const out = new Map<string, MedicationRow>();
  let skipped = 0;
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  for (const r of rows) {
    const reg = cell(r, col.ispRegistry).toUpperCase().replace(/\s+/g, "");
    const brand = cell(r, col.brandName);
    const ingredient = cell(r, col.activeIngredient);
    if (!reg || !brand) {
      skipped++;
      continue;
    }
    const status = normText(cell(r, col.status));
    out.set(reg, {
      ispRegistry: reg,
      brandName: brand.slice(0, 200),
      activeIngredient: (ingredient || brand).slice(0, 300),
      form: cell(r, col.form) || null,
      strength: cell(r, col.strength) || extractStrength(brand) || extractStrength(ingredient),
      saleCondition: classifySaleCondition(cell(r, col.saleCondition)),
      holder: cell(r, col.holder) || null,
      // Sin columna de estado se asume vigente; «cancelado», «suspendido» o «no vigente» quedan fuera de la búsqueda.
      active: !status || !/(cancel|suspend|no vigente|caduc|vencid)/.test(status),
    });
  }
  return { rows: Array.from(out.values()), skipped, missing: [] };
}

/** Texto de búsqueda: nombre comercial, principio activo, forma y concentración, sin tildes. */
export const searchTextOf = (m: Pick<MedicationRow, "brandName" | "activeIngredient" | "form" | "strength">) =>
  normText([m.brandName, m.activeIngredient, m.form, m.strength].filter(Boolean).join(" "));

/** Palabras de la búsqueda (todas deben aparecer, en cualquier orden). */
export const queryTerms = (q: string) => normText(q).split(" ").filter((t) => t.length >= 2).slice(0, 5);

/** Orden de resultados: primero el que empieza por la búsqueda (nombre o principio activo), luego vigentes y por nombre. */
export function rankMedications<T extends Pick<MedicationRow, "brandName" | "activeIngredient">>(items: T[], q: string): T[] {
  const nq = normText(q);
  const score = (m: T) => {
    const b = normText(m.brandName);
    const a = normText(m.activeIngredient);
    if (b.startsWith(nq)) return 0;
    if (a.startsWith(nq)) return 1;
    if (b.includes(nq) || a.includes(nq)) return 2;
    return 3;
  };
  return items.slice().sort((x, y) => score(x) - score(y) || x.brandName.localeCompare(y.brandName, "es"));
}

/** Fila del encabezado: la primera que tenga registro, nombre y principio activo. */
export function findCatalogHeader(table: string[][]): number {
  for (let i = 0; i < Math.min(table.length, 30); i++) {
    const c = mapColumns(table[i]);
    if (c.ispRegistry >= 0 && c.brandName >= 0 && c.activeIngredient >= 0) return i;
  }
  return -1;
}

const fingerprint = (m: MedicationRow) => JSON.stringify([m.brandName, m.activeIngredient, m.form, m.strength, m.saleCondition, m.holder, m.active]);

/**
 * Importación repetible: compara el archivo con lo que ya hay. Con el archivo completo (lo normal), los registros
 * que ya no vienen se marcan no vigentes (nunca se borran: una receta antigua puede apuntar a ellos).
 */
export function planCatalogImport(
  existing: Array<MedicationRow>,
  incoming: MedicationRow[],
  opts: { fullFile: boolean } = { fullFile: true },
): { create: MedicationRow[]; update: MedicationRow[]; deactivate: string[]; unchanged: number } {
  const byReg = new Map(existing.map((e) => [e.ispRegistry, e]));
  const seen = new Set<string>();
  const create: MedicationRow[] = [];
  const update: MedicationRow[] = [];
  let unchanged = 0;
  for (const row of incoming) {
    seen.add(row.ispRegistry);
    const prev = byReg.get(row.ispRegistry);
    if (!prev) create.push(row);
    else if (fingerprint(prev) !== fingerprint(row)) update.push(row);
    else unchanged++;
  }
  const deactivate = opts.fullFile ? existing.filter((e) => e.active && !seen.has(e.ispRegistry)).map((e) => e.ispRegistry) : [];
  return { create, update, deactivate, unchanged };
}

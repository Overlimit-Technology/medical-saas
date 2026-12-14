/**
 * F-103 · Odontograma gráfico con numeración FDI. El valor del campo es JSON { v: 1, den, t } y se guarda cifrado
 * como cualquier otro campo de la atención. Convención de colores habitual: rojo = hallazgo por tratar (caries,
 * extracción indicada), azul = lo que ya existe (restauración, corona, endodoncia, implante, pieza ausente).
 * Vista de frente: la derecha del paciente (cuadrantes 1, 4, 5 y 8) queda a la izquierda de la imagen.
 */

export const SURFACES = ["v", "l", "m", "d", "o"] as const;
export type Surface = (typeof SURFACES)[number];
/** Nombre corto de la cara según la pieza: incisal en incisivos y caninos, palatina en las superiores. */
export function surfaceLabel(n: number, s: Surface): string {
  if (s === "o") return n % 10 <= 3 ? "I" : "O";
  if (s === "l") return isUpper(n) ? "P" : "L";
  return s.toUpperCase();
}
const SURFACE_ORDER: Surface[] = ["o", "m", "d", "v", "l"];

export const SURFACE_MARKS = [
  { key: "caries", label: "Caries", color: "#dc2626" },
  { key: "resto", label: "Restauración", color: "#2563eb" },
] as const;
export type SurfaceMark = (typeof SURFACE_MARKS)[number]["key"];

export const TOOTH_STATUSES = [
  { key: "ausente", label: "Ausente", color: "#2563eb" },
  { key: "extraer", label: "Extracción indicada", color: "#dc2626" },
  { key: "corona", label: "Corona", color: "#2563eb" },
  { key: "endo", label: "Endodoncia", color: "#2563eb" },
  { key: "implante", label: "Implante", color: "#2563eb" },
] as const;
export type ToothStatus = (typeof TOOTH_STATUSES)[number]["key"];

/** Mismo tope que cualquier campo de la atención (`consultationSchemas.ts`). */
export const ODONTOGRAM_MAX_CHARS = 8000;

export type Dentition = "perm" | "temp" | "mixta";
export const DENTITIONS: { key: Dentition; label: string }[] = [
  { key: "perm", label: "Permanente" },
  { key: "temp", label: "Temporal" },
  { key: "mixta", label: "Mixta" },
];

export type Tooth = { s?: ToothStatus; f?: Partial<Record<Surface, SurfaceMark>>; n?: string };
export type Odontogram = { v: 1; den: Dentition; t: Record<string, Tooth> };

const range = (q: number, from: number, to: number) => {
  const out: number[] = [];
  const step = from <= to ? 1 : -1;
  for (let i = from; step > 0 ? i <= to : i >= to; i += step) out.push(q * 10 + i);
  return out;
};

/** Filas tal como se dibujan, de izquierda a derecha de la imagen. */
export const ROWS = {
  permUpper: [...range(1, 8, 1), ...range(2, 1, 8)],
  tempUpper: [...range(5, 5, 1), ...range(6, 1, 5)],
  tempLower: [...range(8, 5, 1), ...range(7, 1, 5)],
  permLower: [...range(4, 8, 1), ...range(3, 1, 8)],
} as const;

const ALL_TEETH = new Set<number>([...ROWS.permUpper, ...ROWS.tempUpper, ...ROWS.tempLower, ...ROWS.permLower]);
export const isTooth = (n: number) => ALL_TEETH.has(n);
export const isUpper = (n: number) => [1, 2, 5, 6].includes(Math.floor(n / 10));
/** Cuadrantes de la derecha del paciente: su cara mesial mira hacia la derecha de la imagen. */
export const isPatientRight = (n: number) => [1, 4, 5, 8].includes(Math.floor(n / 10));

export function rowsFor(den: Dentition): number[][] {
  if (den === "perm") return [[...ROWS.permUpper], [...ROWS.permLower]];
  if (den === "temp") return [[...ROWS.tempUpper], [...ROWS.tempLower]];
  return [[...ROWS.permUpper], [...ROWS.tempUpper], [...ROWS.tempLower], [...ROWS.permLower]];
}

const isStatus = (s: unknown): s is ToothStatus => TOOTH_STATUSES.some((x) => x.key === s);
const isMark = (s: unknown): s is SurfaceMark => SURFACE_MARKS.some((x) => x.key === s);
const isSurface = (s: unknown): s is Surface => (SURFACES as readonly string[]).includes(s as string);
export const statusOf = (k: ToothStatus) => TOOTH_STATUSES.find((x) => x.key === k)!;
export const markOf = (k: SurfaceMark) => SURFACE_MARKS.find((x) => x.key === k)!;

export function emptyOdontogram(den: Dentition = "perm"): Odontogram {
  return { v: 1, den, t: {} };
}

const isEmptyTooth = (t: Tooth) => !t.s && !(t.f && Object.keys(t.f).length) && !t.n;

/** Lee el valor guardado; descarta lo que no tenga forma válida. */
export function parseOdontogram(value: string): Odontogram {
  if (!value) return emptyOdontogram();
  try {
    const raw = JSON.parse(value) as { den?: unknown; t?: unknown };
    const den: Dentition = raw?.den === "temp" || raw?.den === "mixta" ? raw.den : "perm";
    const teeth: Record<string, Tooth> = {};
    if (raw?.t && typeof raw.t === "object") {
      for (const [key, v] of Object.entries(raw.t as Record<string, unknown>)) {
        const n = Number(key);
        if (!Number.isInteger(n) || !isTooth(n) || !v || typeof v !== "object") continue;
        const o = v as Record<string, unknown>;
        const tooth: Tooth = {};
        if (isStatus(o.s)) tooth.s = o.s;
        if (o.f && typeof o.f === "object" && tooth.s !== "ausente") {
          const f: Partial<Record<Surface, SurfaceMark>> = {};
          for (const [sk, mv] of Object.entries(o.f as Record<string, unknown>)) if (isSurface(sk) && isMark(mv)) f[sk] = mv;
          if (Object.keys(f).length) tooth.f = f;
        }
        if (typeof o.n === "string" && o.n.trim()) tooth.n = o.n.trim().slice(0, 80);
        if (!isEmptyTooth(tooth)) teeth[String(n)] = tooth;
      }
    }
    return { v: 1, den, t: teeth };
  } catch {
    return emptyOdontogram();
  }
}

export function serializeOdontogram(o: Odontogram): string {
  return Object.keys(o.t).length ? JSON.stringify({ v: 1, den: o.den, t: o.t }) : "";
}

function withTooth(o: Odontogram, n: number, next: Tooth): Odontogram {
  const t = { ...o.t };
  if (isEmptyTooth(next)) delete t[String(n)];
  else t[String(n)] = next;
  return { ...o, t };
}

/** Marca o desmarca una cara (si ya tenía esa misma marca, la quita). Una pieza ausente no tiene caras. */
export function toggleSurface(o: Odontogram, n: number, surface: Surface, mark: SurfaceMark): Odontogram {
  if (!isTooth(n)) return o;
  const cur = o.t[String(n)] ?? {};
  if (cur.s === "ausente" || cur.s === "implante") return o;
  const f = { ...(cur.f ?? {}) };
  if (f[surface] === mark) delete f[surface];
  else f[surface] = mark;
  const next: Tooth = { ...cur, f: Object.keys(f).length ? f : undefined };
  if (!next.f) delete next.f;
  return withTooth(o, n, next);
}

/** Pone o quita el estado de la pieza. «Ausente» e «Implante» borran las caras. */
export function toggleStatus(o: Odontogram, n: number, status: ToothStatus): Odontogram {
  if (!isTooth(n)) return o;
  const cur = o.t[String(n)] ?? {};
  const next: Tooth = { ...cur };
  if (cur.s === status) delete next.s;
  else {
    next.s = status;
    if (status === "ausente" || status === "implante") delete next.f;
  }
  return withTooth(o, n, next);
}

export function clearTooth(o: Odontogram, n: number): Odontogram {
  const t = { ...o.t };
  delete t[String(n)];
  return { ...o, t };
}

export function setToothNote(o: Odontogram, n: number, note: string): Odontogram {
  if (!isTooth(n)) return o;
  const cur = o.t[String(n)] ?? {};
  const next: Tooth = { ...cur };
  const clean = note.slice(0, 80);
  if (clean.trim()) next.n = clean;
  else delete next.n;
  return withTooth(o, n, next);
}

/** Piezas con algo registrado, en el orden clínico (11, 12 … 48, luego temporales). */
export function sortedTeeth(o: Odontogram): number[] {
  return Object.keys(o.t)
    .map(Number)
    .sort((a, b) => a - b);
}

/** Conteos para el resumen: piezas, no caras. */
export function odontogramCounts(o: Odontogram) {
  let caries = 0;
  let restored = 0;
  let missing = 0;
  let extract = 0;
  for (const t of Object.values(o.t)) {
    const marks = Object.values(t.f ?? {});
    if (marks.includes("caries")) caries += 1;
    if (marks.includes("resto") || t.s === "corona") restored += 1;
    if (t.s === "ausente") missing += 1;
    if (t.s === "extraer") extract += 1;
  }
  return { caries, restored, missing, extract };
}

/** «16: caries O-M · restauración D», una línea por pieza. */
export function describeTooth(n: number, t: Tooth): string {
  const parts: string[] = [];
  if (t.s) parts.push(statusOf(t.s).label.toLowerCase());
  for (const mark of SURFACE_MARKS) {
    const faces = SURFACE_ORDER.filter((s) => t.f?.[s] === mark.key).map((s) => surfaceLabel(n, s));
    if (faces.length) parts.push(`${mark.label.toLowerCase()} ${faces.join("-")}`);
  }
  if (t.n) parts.push(t.n);
  return parts.length ? `${n}: ${parts.join(" · ")}` : String(n);
}

/** Texto para el documento, la nota y el «antes». */
export function summarizeOdontogram(value: string): string {
  const o = parseOdontogram(value);
  const teeth = sortedTeeth(o);
  if (!teeth.length) return "";
  return teeth.map((n) => describeTooth(n, o.t[String(n)])).join("\n");
}

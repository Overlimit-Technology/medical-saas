/**
 * F-009 · Ficha estética facial: puntos marcados sobre un rostro de frente (viewBox 200×240). El valor del campo
 * es JSON { v: 1, points: [...] } y se guarda cifrado como cualquier otro campo de la atención.
 * Lados según el paciente: vista de frente, su derecha queda a la izquierda de quien mira.
 */

export const FACE_VIEWBOX = { w: 200, h: 240 } as const;
export const FACE_MAX_POINTS = 50;

export const FACE_PRODUCTS = [
  { key: "toxina", label: "Toxina botulínica", color: "#7c3aed", hint: "4 U" },
  { key: "ah", label: "Ácido hialurónico", color: "#0891b2", hint: "0,2 ml" },
  { key: "bio", label: "Bioestimulador", color: "#d97706", hint: "0,5 ml" },
  { key: "meso", label: "Mesoterapia o skinbooster", color: "#16a34a", hint: "0,1 ml" },
  { key: "hilos", label: "Hilos tensores", color: "#db2777", hint: "1 hilo" },
  { key: "otro", label: "Otro", color: "#475569", hint: "" },
] as const;
export type FaceProduct = (typeof FACE_PRODUCTS)[number]["key"];

export const FACE_ZONES = [
  "Frente",
  "Glabela",
  "Sien derecha",
  "Sien izquierda",
  "Ceja derecha",
  "Ceja izquierda",
  "Patas de gallo derecha",
  "Patas de gallo izquierda",
  "Ojera derecha",
  "Ojera izquierda",
  "Nariz",
  "Pómulo derecho",
  "Pómulo izquierdo",
  "Surco nasogeniano derecho",
  "Surco nasogeniano izquierdo",
  "Labio superior",
  "Labio inferior",
  "Comisura derecha",
  "Comisura izquierda",
  "Mentón",
  "Mandíbula derecha",
  "Mandíbula izquierda",
  "Otra zona",
] as const;

export type FacePoint = { n: number; x: number; y: number; z: string; p: FaceProduct; a: string; t?: string };
export type FaceMap = { v: 1; points: FacePoint[] };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isProduct = (s: unknown): s is FaceProduct => FACE_PRODUCTS.some((p) => p.key === s);
export const productOf = (key: string) => FACE_PRODUCTS.find((p) => p.key === key) ?? FACE_PRODUCTS[FACE_PRODUCTS.length - 1];

/** Zona probable de un punto (se puede cambiar a mano). x crece hacia la izquierda del paciente. */
export function faceZoneAt(x: number, y: number): string {
  const right = x < 100; // derecha del paciente = izquierda de la imagen
  const side = (r: string, l: string) => (right ? r : l);
  const dx = Math.abs(x - 100);
  if (y < 32 || y > 224 || dx > 82) return "Otra zona";
  if (y < 78) return dx > 46 && y > 56 ? side("Sien derecha", "Sien izquierda") : "Frente";
  if (y < 96) {
    if (dx <= 12) return "Glabela";
    if (dx >= 50) return side("Patas de gallo derecha", "Patas de gallo izquierda");
    return side("Ceja derecha", "Ceja izquierda");
  }
  if (y < 122) {
    if (dx <= 10) return "Nariz";
    if (dx >= 50) return side("Patas de gallo derecha", "Patas de gallo izquierda");
    return side("Ojera derecha", "Ojera izquierda");
  }
  if (y < 150) {
    if (dx <= 12) return "Nariz";
    if (dx <= 30 && y >= 140) return side("Surco nasogeniano derecho", "Surco nasogeniano izquierdo");
    return side("Pómulo derecho", "Pómulo izquierdo");
  }
  if (y < 190) {
    if (dx <= 18) return y < 172 ? "Labio superior" : "Labio inferior";
    if (dx <= 30) return y < 172 ? side("Surco nasogeniano derecho", "Surco nasogeniano izquierdo") : side("Comisura derecha", "Comisura izquierda");
    return side("Mandíbula derecha", "Mandíbula izquierda");
  }
  if (dx <= 26) return "Mentón";
  return side("Mandíbula derecha", "Mandíbula izquierda");
}

export function emptyFaceMap(): FaceMap {
  return { v: 1, points: [] };
}

/** Lee el valor guardado; descarta lo que no tenga forma válida. */
export function parseFaceMap(value: string): FaceMap {
  if (!value) return emptyFaceMap();
  try {
    const raw = JSON.parse(value) as { points?: unknown };
    const list = Array.isArray(raw?.points) ? raw.points : [];
    const points: FacePoint[] = [];
    for (const r of list.slice(0, FACE_MAX_POINTS)) {
      const o = r as Record<string, unknown>;
      if (typeof o?.x !== "number" || typeof o?.y !== "number" || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
      const x = clamp(Math.round(o.x * 2) / 2, 0, FACE_VIEWBOX.w);
      const y = clamp(Math.round(o.y * 2) / 2, 0, FACE_VIEWBOX.h);
      const p: FacePoint = {
        n: typeof o.n === "number" && Number.isInteger(o.n) && o.n > 0 ? o.n : points.length + 1,
        x,
        y,
        z: typeof o.z === "string" && o.z.trim() ? o.z.trim().slice(0, 40) : faceZoneAt(x, y),
        p: isProduct(o.p) ? o.p : "otro",
        a: typeof o.a === "string" ? o.a.trim().slice(0, 20) : "",
      };
      if (typeof o.t === "string" && o.t.trim()) p.t = o.t.trim().slice(0, 60);
      points.push(p);
    }
    return { v: 1, points };
  } catch {
    return emptyFaceMap();
  }
}

export function serializeFaceMap(map: FaceMap): string {
  return map.points.length ? JSON.stringify({ v: 1, points: map.points.slice(0, FACE_MAX_POINTS) }) : "";
}

export function addFacePoint(map: FaceMap, x: number, y: number, product: FaceProduct, amount = ""): FaceMap {
  if (map.points.length >= FACE_MAX_POINTS) return map;
  const n = map.points.reduce((m, p) => Math.max(m, p.n), 0) + 1;
  const px = clamp(Math.round(x * 2) / 2, 0, FACE_VIEWBOX.w);
  const py = clamp(Math.round(y * 2) / 2, 0, FACE_VIEWBOX.h);
  return { v: 1, points: [...map.points, { n, x: px, y: py, z: faceZoneAt(px, py), p: product, a: amount.trim().slice(0, 20) }] };
}

/** «4 U», «0,2 ml», «1 hilo» → cantidad y unidad (para sumar por producto). */
export function parseAmount(a: string): { value: number; unit: string } | null {
  const m = a.trim().match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-Záéíóú]*)\.?$/);
  if (!m) return null;
  const value = Number(m[1].replace(",", "."));
  if (!Number.isFinite(value)) return null;
  const u = m[2].toLowerCase();
  const unit = u === "u" || u === "ui" || u.startsWith("unidad") ? "U" : u === "ml" || u === "cc" ? "ml" : u.startsWith("hilo") ? "hilos" : u;
  return { value, unit };
}

const fmt = (n: number) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(n);

/** Totales por producto: cantidad sumada (si todas las cantidades comparten unidad), puntos y zonas. */
export function faceTotals(map: FaceMap) {
  return FACE_PRODUCTS.map((prod) => {
    const pts = map.points.filter((p) => p.p === prod.key);
    if (!pts.length) return null;
    const amounts = pts.map((p) => parseAmount(p.a));
    const units = new Set(amounts.filter(Boolean).map((a) => a!.unit));
    const allParsed = amounts.every(Boolean);
    const total = allParsed && units.size === 1 ? { value: amounts.reduce((s, a) => s + a!.value, 0), unit: Array.from(units)[0] } : null;
    const zones = new Map<string, number>();
    for (const p of pts) zones.set(p.z, (zones.get(p.z) ?? 0) + 1);
    return { product: prod.key, label: prod.label, color: prod.color, points: pts.length, total, zones: Array.from(zones.entries()).map(([zone, count]) => ({ zone, count })) };
  }).filter((x): x is NonNullable<typeof x> => x !== null);
}

/** Texto para el documento, la nota y el «antes». */
export function summarizeFaceMap(value: string): string {
  const map = parseFaceMap(value);
  if (!map.points.length) return "";
  return faceTotals(map)
    .map((t) => {
      const head = `${t.label}: ${t.total ? `${fmt(t.total.value)}${t.total.unit ? ` ${t.total.unit}` : ""} en ` : ""}${t.points} punto${t.points === 1 ? "" : "s"}`;
      const zones = t.zones.map((z) => (z.count > 1 ? `${z.zone.toLowerCase()} ×${z.count}` : z.zone.toLowerCase())).join(", ");
      return `${head} (${zones})`;
    })
    .join("\n");
}

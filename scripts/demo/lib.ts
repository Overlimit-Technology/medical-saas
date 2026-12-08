/**
 * Utilidades del seed de demostración: azar repetible, fechas en hora de Chile, RUT válidos y archivos de ejemplo
 * (imágenes PNG y PDF) generados en el momento, sin datos reales.
 */
import { PNG } from "pngjs";
import { jsPDF } from "jspdf";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "@/lib/chileTime";

/** Dominio de todas las cuentas y contactos de la demo: no recibe correo. */
export const DEMO_DOMAIN = "demo.zensya.cl";
export const demoEmail = (local: string) => `${local}@${DEMO_DOMAIN}`;

// ---------------------------------------------------------------------------
// Azar repetible (misma semilla = mismos datos)
// ---------------------------------------------------------------------------

export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  };
}
export type Rng = ReturnType<typeof rng>;

// ---------------------------------------------------------------------------
// Fechas (siempre en hora de Chile)
// ---------------------------------------------------------------------------

export const today = () => chileDateString(new Date());
export const dayOffset = (days: number) => addDaysToDateString(today(), days);
export const at = (date: string, time: string) => chileLocalToDate(date, time);
export const isWorkday = (date: string) => {
  const w = weekdayOf(date);
  return w >= 1 && w <= 5;
};
export const monthOf = (date: string) => date.slice(0, 7);
export const addMinutes = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60_000);
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Mes anterior a uno dado (YYYY-MM). */
export function previousMonth(month: string, back = 1) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// RUT chileno válido (dígito verificador correcto)
// ---------------------------------------------------------------------------

export function rutDv(body: number) {
  let sum = 0;
  let mul = 2;
  for (const digit of String(body).split("").reverse()) {
    sum += Number(digit) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}
export const formatRut = (body: number) => `${String(body).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${rutDv(body)}`;
export const normalizeRut = (body: number) => `${body}${rutDv(body)}`;

// ---------------------------------------------------------------------------
// Archivos de ejemplo
// ---------------------------------------------------------------------------

function pngBuffer(width: number, height: number, paint: (x: number, y: number) => [number, number, number]) {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      const i = (width * y + x) << 2;
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** «Radiografía» en escala de grises: formas óseas suaves sobre fondo oscuro (inventada). */
export function fakeXray(seed: number, kind: "dental" | "torax" | "rodilla" = "dental") {
  const r = rng(seed);
  const w = 640;
  const h = 420;
  const blobs = Array.from({ length: kind === "dental" ? 14 : 6 }, (_, i) => ({
    cx: kind === "dental" ? 50 + i * 42 + r.int(-6, 6) : r.int(140, 500),
    cy: kind === "dental" ? (i % 2 ? 150 : 270) + r.int(-10, 10) : r.int(90, 330),
    rx: kind === "dental" ? r.int(14, 20) : r.int(40, 110),
    ry: kind === "dental" ? r.int(40, 60) : r.int(30, 90),
    v: r.int(140, 220),
  }));
  return pngBuffer(w, h, (x, y) => {
    let v = 18 + 30 * Math.exp(-(((x - w / 2) / (w * 0.6)) ** 2 + ((y - h / 2) / (h * 0.6)) ** 2));
    for (const b of blobs) {
      const d = ((x - b.cx) / b.rx) ** 2 + ((y - b.cy) / b.ry) ** 2;
      if (d < 1) v = Math.max(v, b.v * (1 - d * 0.55));
    }
    const n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
    const g = clamp(v + n * 10);
    return [g, g, g];
  });
}

/** «Foto clínica» de piel en tonos cálidos con una mancha (inventada). */
export function fakeSkinPhoto(seed: number) {
  const r = rng(seed);
  const w = 600;
  const h = 450;
  const spot = { cx: r.int(220, 380), cy: r.int(160, 290), rad: r.int(35, 70) };
  return pngBuffer(w, h, (x, y) => {
    const shade = 0.85 + 0.15 * Math.sin(x / 90) * Math.cos(y / 110);
    let [cr, cg, cb] = [224 * shade, 182 * shade, 156 * shade];
    const d = Math.hypot(x - spot.cx, y - spot.cy) / spot.rad;
    if (d < 1) {
      const k = 1 - d;
      cr -= 60 * k;
      cg -= 75 * k;
      cb -= 60 * k;
    }
    return [clamp(cr), clamp(cg), clamp(cb)];
  });
}

/** Firma dibujada (trazo negro sobre blanco), como la que guarda la pantalla de firma. */
export function fakeSignatureDataUrl(seed: number) {
  const r = rng(seed);
  const w = 360;
  const h = 120;
  const a = r.int(14, 24);
  const f = 0.04 + r.next() * 0.03;
  const buf = pngBuffer(w, h, (x, y) => {
    if (x < 30 || x > 330) return [255, 255, 255];
    const cy = 60 + a * Math.sin(x * f) * Math.cos(x * f * 0.37);
    return Math.abs(y - cy) < 2.2 ? [17, 24, 39] : [255, 255, 255];
  });
  return `data:image/png;base64,${buf.toString("base64")}`;
}

/** PDF simple de una página con título y líneas (resultados de examen, informes externos). */
export function fakePdf(title: string, lines: string[]) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFontSize(16);
  doc.text(title, 48, 64);
  doc.setFontSize(10);
  doc.setTextColor(120);
  doc.text("Documento de demostración · datos ficticios", 48, 82);
  doc.setTextColor(20);
  doc.setFontSize(11);
  let y = 116;
  for (const line of lines) {
    for (const part of doc.splitTextToSize(line, 500) as string[]) {
      doc.text(part, 48, y);
      y += 16;
    }
  }
  return Buffer.from(doc.output("arraybuffer"));
}

// ---------------------------------------------------------------------------
// Varios
// ---------------------------------------------------------------------------

export function log(step: string, detail = "") {
  const t = new Date().toLocaleTimeString("es-CL", { hour12: false });
  console.log(`[${t}] ${step}${detail ? ` · ${detail}` : ""}`);
}

/** Corre tareas de a `size` en paralelo (para no saturar la conexión). */
export async function inBatches<T, R>(items: readonly T[], size: number, fn: (item: T, index: number) => Promise<R>) {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map((item, j) => fn(item, i + j)))));
  }
  return out;
}

/**
 * Qué tan confiable es una medida en milímetros sobre una imagen.
 *
 * - `real`: escáner, resonancia y ecografía traen su escala; una radiografía también, si el centro la calibró con un
 *   objeto de tamaño conocido.
 * - `approx`: una radiografía sin calibrar. La escala es la de la placa: el hueso queda algo más grande que en la
 *   persona, porque está separado de ella.
 * - `none`: no trae escala. No se muestran milímetros.
 */
export type ScaleLevel = "real" | "approx" | "none";

export type ScaleTags = {
  modality?: string | null;
  sopClassUid?: string | null;
  /** (0028,0030): alto y ancho de un punto, en mm. */
  pixelSpacing?: number[] | null;
  /** (0018,1164): lo mismo, medido en la placa. */
  imagerPixelSpacing?: number[] | null;
  /** (0028,0A02): GEOMETRY o FIDUCIAL si el centro calibró. */
  calibrationType?: string | null;
  /** (0018,1114): cuánto agranda la proyección. */
  magnification?: number | null;
  /** (0018,1110) y (0018,1111): distancia del tubo a la placa y al paciente, en mm. */
  sourceToDetector?: number | null;
  sourceToPatient?: number | null;
  /** (0018,6011): zonas de una ecografía con su escala propia. */
  ultrasoundRegions?: number;
};

export type Scale = {
  level: ScaleLevel;
  /** mm por punto: [alto, ancho]. null si no hay. */
  spacing: [number, number] | null;
  label: string;
  help: string;
};

const PROJECTION_MODALITIES = new Set(["CR", "DX", "RG", "RF", "MG", "PX", "IO", "XA"]);
const PROJECTION_CLASS = /^1\.2\.840\.10008\.5\.1\.4\.1\.1\.(1(\.|$)|12\.)/;
/** Imagen escaneada o foto: aunque traiga un número, no se sabe de dónde salió. */
const SECONDARY_CLASS = "1.2.840.10008.5.1.4.1.1.7";

const pair = (v: number[] | null | undefined): [number, number] | null => (v && v.length >= 2 && v[0] > 0 && v[1] > 0 && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [v[0], v[1]] : null);

const REAL = { label: "Milímetros reales", help: "La imagen trae su escala: lo que midas está en milímetros reales." };
const APPROX = { label: "Medida aproximada", help: "Es una radiografía sin calibrar: la medida puede salir algo más grande que en la persona." };
const NONE = { label: "Sin escala", help: "La imagen no trae su tamaño real: sirve para comparar, no para medir en milímetros." };

export function measureScale(t: ScaleTags): Scale {
  const own = pair(t.pixelSpacing);
  const plate = pair(t.imagerPixelSpacing);
  const modality = (t.modality ?? "").trim().toUpperCase();
  const sop = t.sopClassUid ?? "";

  if ((t.ultrasoundRegions ?? 0) > 0) return { level: "real", spacing: own, ...REAL, help: "La ecografía trae su escala: mide dentro de la imagen del equipo." };

  if (PROJECTION_CLASS.test(sop) || PROJECTION_MODALITIES.has(modality)) {
    const calibrated = /^(GEOMETRY|FIDUCIAL)$/i.test((t.calibrationType ?? "").trim());
    if (own && calibrated) return { level: "real", spacing: own, ...REAL };
    // Con distancias o aumento conocidos se corrige la proyección, pero sigue siendo una estimación.
    const factor =
      t.magnification && t.magnification > 1
        ? t.magnification
        : t.sourceToDetector && t.sourceToPatient && t.sourceToPatient > 0 && t.sourceToPatient < t.sourceToDetector
          ? t.sourceToDetector / t.sourceToPatient
          : 1;
    // Si las dos escalas difieren, el centro ya corrigió la de la imagen: se usa esa y no se corrige de nuevo.
    if (own && plate && Math.abs(own[0] - plate[0]) > 1e-6) return { level: "approx", spacing: own, ...APPROX };
    const base = plate ?? own;
    if (base) return { level: "approx", spacing: [base[0] / factor, base[1] / factor], ...APPROX };
    return { level: "none", spacing: null, ...NONE };
  }

  if (own) return sop.startsWith(SECONDARY_CLASS) ? { level: "approx", spacing: own, ...APPROX, help: "Es una imagen escaneada: la escala la puso quien la digitalizó." } : { level: "real", spacing: own, ...REAL };
  return { level: "none", spacing: null, ...NONE };
}

/** Número para leer: coma decimal y sin ceros de más («52,3»). */
export const readable = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString("es-CL", { maximumFractionDigits: 1 });

/**
 * Unidad de la librería → la que se muestra. Llega como «mm», «mm Proj», «cm US Region», «px²»…
 * «puntos» y no «px»: así nadie la confunde con milímetros.
 */
export function unitText(unit: string | null | undefined, level: ScaleLevel): string {
  const u = (unit ?? "").split(" ")[0];
  const area = u.endsWith("²") ? "²" : "";
  if (level === "none" || u.startsWith("px")) return area ? "puntos²" : "puntos";
  return `${u || `mm${area}`}${level === "approx" ? " aprox." : ""}`;
}

/**
 * Texto de una medida, en castellano y con su confianza («52,3 mm aprox.»). `stats` son los números que calcula la
 * librería. La densidad solo se muestra en un escáner: en otras imágenes ese número no significa nada.
 */
export function measureLines(tool: string, stats: Record<string, unknown> | null | undefined, level: ScaleLevel, scanner: boolean): string[] {
  if (!stats) return [];
  const num = (k: string) => (typeof stats[k] === "number" && Number.isFinite(stats[k]) ? (stats[k] as number) : null);
  const unit = (k: string) => (typeof stats[k] === "string" ? (stats[k] as string) : null);
  if (tool === "Length") return num("length") === null ? [] : [`${readable(num("length")!)} ${unitText(unit("unit"), level)}`];
  if (tool === "Angle" || tool === "CobbAngle") return num("angle") === null ? [] : [`${readable(num("angle")!)}°`];
  if (tool === "Probe") return scanner && num("value") !== null ? [`Densidad ${Math.round(num("value")!)} HU`] : [];
  const out: string[] = [];
  if (num("area") !== null && !stats.isEmptyArea) out.push(`Área ${readable(num("area")!)} ${unitText(unit("areaUnit"), level)}`);
  if (scanner && num("mean") !== null) {
    out.push(`Densidad media ${Math.round(num("mean")!)} HU`);
    if (num("min") !== null && num("max") !== null) out.push(`Entre ${Math.round(num("min")!)} y ${Math.round(num("max")!)} HU`);
  }
  return out;
}

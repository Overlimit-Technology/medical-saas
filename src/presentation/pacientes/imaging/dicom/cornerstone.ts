import type { DataSet } from "dicom-parser";
import { hasSlices, isScanner } from "@/lib/imaging/modality";
import { measureLines, measureScale, type Scale, type ScaleTags } from "@/lib/imaging/scale";
import { makeThumb } from "@/lib/imaging/thumbnail";

/**
 * Motor del visor (Cornerstone3D): se inicia una sola vez por pestaña y se sirve desde el propio dominio.
 * Aquí vive lo que la librería no resuelve sola: la escala real de cada imagen, los textos en castellano y las
 * miniaturas.
 */
export type CsTools = typeof import("@cornerstonejs/tools");
export type CsCore = typeof import("@cornerstonejs/core");
type CsLoader = typeof import("@cornerstonejs/dicom-image-loader");
export type Cs = { core: CsCore; tools: CsTools; loader: CsLoader };

export const TOOL_CLASS = (t: CsTools) =>
  ({
    WindowLevel: t.WindowLevelTool,
    Pan: t.PanTool,
    Zoom: t.ZoomTool,
    Length: t.LengthTool,
    Angle: t.AngleTool,
    CobbAngle: t.CobbAngleTool,
    EllipticalROI: t.EllipticalROITool,
    RectangleROI: t.RectangleROITool,
    PlanarFreehandROI: t.PlanarFreehandROITool,
    Probe: t.ProbeTool,
    ArrowAnnotate: t.ArrowAnnotateTool,
    Label: t.LabelTool,
    Eraser: t.EraserTool,
    Crosshairs: t.CrosshairsTool,
  }) as const;

let starting: Promise<Cs> | null = null;
let cs: Cs | null = null;

export function ensureCornerstone(): Promise<Cs> {
  if (!starting) {
    starting = (async () => {
      const core = await import("@cornerstonejs/core");
      const loader = await import("@cornerstonejs/dicom-image-loader");
      const tools = await import("@cornerstonejs/tools");
      await core.init();
      loader.init({ maxWebWorkers: Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))) });
      tools.init();
      for (const T of [...Object.values(TOOL_CLASS(tools)), tools.StackScrollTool] as Array<Parameters<CsTools["addTool"]>[0]>) {
        try {
          tools.addTool(T);
        } catch {
          /* ya agregada */
        }
      }
      cs = { core, tools, loader };
      core.metaData.addProvider(calibrationProvider, 12_000);
      // Trazos y letras más grandes que los de fábrica: se leen desde la silla y se agarran con el dedo.
      const touch = window.matchMedia?.("(pointer: coarse)").matches;
      const style = tools.annotation.config.style;
      const base = style.getDefaultToolStyles() as { global?: object };
      style.setDefaultToolStyles({
        ...base,
        global: {
          ...base.global,
          color: "rgb(80, 201, 213)",
          colorHighlighted: "rgb(255, 214, 102)",
          colorSelected: "rgb(255, 214, 102)",
          colorLocked: "rgb(190, 205, 214)",
          lineWidth: touch ? "3" : "2",
          textBoxFontFamily: "Lexend, 'Segoe UI', system-ui, sans-serif",
          textBoxFontSize: touch ? "17px" : "15px",
          textBoxColor: "rgb(255, 255, 255)",
          textBoxColorHighlighted: "rgb(255, 214, 102)",
          textBoxColorSelected: "rgb(255, 214, 102)",
          textBoxColorLocked: "rgb(225, 232, 236)",
          textBoxBackground: "rgba(8, 11, 4, 0.72)",
        },
      } as never);
      // Trae por adelantado los cortes vecinos: pasar las imágenes no se queda pegado.
      (tools.utilities.stackContextPrefetch as unknown as { setConfiguration: (c: object) => void }).setConfiguration({ maxImagesToPrefetch: 40, minBefore: 4, maxAfter: 12, directionExtraImages: 16, preserveExistingPool: false });
      return cs;
    })();
    // Si falló por la conexión, el próximo intento parte de cero.
    starting.catch(() => {
      starting = null;
    });
  }
  return starting;
}

// ── Escala ───────────────────────────────────────────────────────────────────
const scales = new Map<string, Scale>();
const calibrations = new Map<string, object | null>();

/** Archivo ya leído de una imagen; vacío mientras no se descarga. */
function dataSetOf(imageId: string): DataSet | undefined {
  if (!cs) return undefined;
  try {
    const { url, frame } = cs.loader.wadouri.parseImageId(imageId) as { url: string; frame?: number };
    return cs.loader.wadouri.dataSetCacheManager.get(frame ? `${url}&frame=${frame}` : url) as DataSet | undefined;
  } catch {
    return undefined;
  }
}

const numbers = (ds: DataSet | undefined, tag: string) => {
  const list = (ds?.string(tag) ?? "").split("\\").map((v) => parseFloat(v)).filter((v) => Number.isFinite(v));
  return list.length ? list : null;
};
const inside = (ds: DataSet | undefined, ...path: string[]) => path.reduce<DataSet | undefined>((d, tag) => d?.elements[tag]?.items?.[0]?.dataSet as DataSet | undefined, ds);

function tagsOf(ds: DataSet): ScaleTags {
  const measures = inside(ds, "x52009229", "x00289110") ?? inside(ds, "x52009230", "x00289110");
  return {
    modality: ds.string("x00080060") ?? null,
    sopClassUid: ds.string("x00080016") ?? null,
    pixelSpacing: numbers(ds, "x00280030") ?? numbers(measures, "x00280030"),
    imagerPixelSpacing: numbers(ds, "x00181164"),
    calibrationType: ds.string("x00280a02") ?? null,
    magnification: numbers(ds, "x00181114")?.[0] ?? null,
    sourceToDetector: numbers(ds, "x00181110")?.[0] ?? null,
    sourceToPatient: numbers(ds, "x00181111")?.[0] ?? null,
    ultrasoundRegions: ds.elements.x00186011?.items?.length ?? 0,
  };
}

/** Qué tan confiables son los milímetros de esa imagen; null mientras no se ha descargado. */
export function scaleOf(imageId: string | null | undefined): Scale | null {
  if (!imageId) return null;
  const known = scales.get(imageId);
  if (known) return known;
  const ds = dataSetOf(imageId);
  if (!ds) return null;
  const scale = measureScale(tagsOf(ds));
  scales.set(imageId, scale);
  return scale;
}

/**
 * Le entrega a la librería la escala que ella descarta: en una radiografía sin posición escribe «px» junto a un número
 * que ya puede venir en milímetros. Siempre el mismo objeto por imagen, porque lo compara por referencia.
 */
function calibrationProvider(type: string, imageId: unknown) {
  if (type !== "calibratedPixelSpacing" || typeof imageId !== "string" || !cs) return undefined;
  const known = calibrations.get(imageId);
  if (known !== undefined) return known ?? undefined;
  const ds = dataSetOf(imageId);
  if (!ds) return undefined;
  const scale = scaleOf(imageId);
  const plane = cs.core.metaData.get("imagePlaneModule", imageId) as { usingDefaultValues?: boolean } | undefined;
  const regions = (ds.elements.x00186011?.items?.length ?? 0) > 0;
  const give = scale?.spacing && !regions && (scale.level === "approx" || plane?.usingDefaultValues);
  const value = give ? { scale: 1, rowPixelSpacing: scale!.spacing![0], columnPixelSpacing: scale!.spacing![1] } : null;
  calibrations.set(imageId, value);
  return value ?? undefined;
}

// ── Textos de las medidas ───────────────────────────────────────────────────────────
type Stats = Record<string, Record<string, unknown> | undefined>;
type MeasureData = { cachedStats?: Stats; text?: string; label?: string };

const modalityOf = (imageId: string) => (cs?.core.metaData.get("generalSeriesModule", imageId) as { modality?: string } | undefined)?.modality;

function linesFor(tool: string, data: MeasureData, targetId: string | string[]): string[] {
  const target = (Array.isArray(targetId) ? targetId : [targetId]).find((t) => data.cachedStats?.[t]);
  if (!target) return [];
  const imageId = target.replace(/^imageId:/, "");
  return measureLines(tool, data.cachedStats?.[target], scaleOf(imageId)?.level ?? "real", isScanner(modalityOf(imageId)));
}

/** Resultado de una medida ya dibujada («52,3 mm»), para la lista y para copiarla en la lectura. */
export function measureValue(tool: string, data: MeasureData | null | undefined): string {
  const target = Object.keys(data?.cachedStats ?? {}).find((k) => data?.cachedStats?.[k]);
  return target ? linesFor(tool, data!, target).join(" · ") : "";
}

type AskText = (done: (text: string) => void, title: string, initial?: string) => void;
/** Ajustes de cada herramienta: textos propios y, en flecha y nota, la ventanita que pide el texto. */
export function toolConfig(tool: string, ask: AskText): object | undefined {
  if (tool === "ArrowAnnotate" || tool === "Label") {
    return {
      getTextCallback: (done: (t: string) => void) => ask(done, tool === "Label" ? "¿Qué quieres anotar?" : "¿Qué señala la flecha?"),
      changeTextCallback: (d: { data?: MeasureData }, _evt: unknown, done: (t: string) => void) => ask(done, "Cambiar la nota", d?.data?.text ?? d?.data?.label ?? ""),
    };
  }
  if (["Length", "Angle", "CobbAngle", "EllipticalROI", "RectangleROI", "PlanarFreehandROI", "Probe"].includes(tool)) {
    return { getTextLines: (data: MeasureData, targetId: string | string[]) => linesFor(tool, data, targetId) };
  }
  return undefined;
}

// ── Miniaturas ────────────────────────────────────────────────────────────────────────
const first = (v: unknown) => (Array.isArray(v) ? Number(v[0]) : typeof v === "number" ? v : null);

/** JPG chico de una imagen del visor, listo para guardar. null si no se pudo leer. */
export async function drawThumb(imageId: string): Promise<string | null> {
  const { core } = await ensureCornerstone();
  const image = (await core.imageLoader.loadAndCacheImage(imageId)) as unknown as {
    rows: number;
    columns: number;
    color?: boolean;
    numberOfComponents?: number;
    slope?: number;
    intercept?: number;
    windowCenter?: number | number[];
    windowWidth?: number | number[];
    invert?: boolean;
    preScale?: { scaled?: boolean };
    getPixelData: () => ArrayLike<number>;
  };
  const scaled = Boolean(image.preScale?.scaled);
  const thumb = makeThumb({
    rows: image.rows,
    columns: image.columns,
    pixels: image.getPixelData(),
    components: image.numberOfComponents ?? (image.color ? 3 : 1),
    slope: scaled ? 1 : image.slope ?? 1,
    intercept: scaled ? 0 : image.intercept ?? 0,
    windowCenter: first(image.windowCenter),
    windowWidth: first(image.windowWidth),
    invert: image.invert,
  });
  if (!thumb) return null;
  const canvas = document.createElement("canvas");
  canvas.width = thumb.width;
  canvas.height = thumb.height;
  canvas.getContext("2d")!.putImageData(new ImageData(thumb.rgba as unknown as Uint8ClampedArray<ArrayBuffer>, thumb.width, thumb.height), 0, 0);
  return canvas.toDataURL("image/jpeg", 0.72);
}

/** Miniatura de un archivo que todavía no se sube (el del medio de cada serie, al importar). */
export async function drawFileThumb(file: Blob): Promise<string | null> {
  const { core, loader } = await ensureCornerstone();
  const imageId = loader.wadouri.fileManager.add(file);
  try {
    return await drawThumb(imageId);
  } catch {
    return null;
  } finally {
    try {
      core.cache.removeImageLoadObject(imageId);
    } catch {
      /* no alcanzó a cargarse */
    }
  }
}

/** Al cerrar: las imágenes son datos de salud, no quedan en la memoria de la pestaña. */
export function forgetImages() {
  scales.clear();
  calibrations.clear();
  try {
    cs?.core.cache.purgeCache();
    cs?.loader.wadouri.dataSetCacheManager.purge();
  } catch {
    /* sin nada que borrar */
  }
}

/** Una serie con cortes suficientes para mirarla en tres planos. */
export const canUsePlanes = (modality: string | null | undefined, images: number) => hasSlices(modality) && images >= 10;

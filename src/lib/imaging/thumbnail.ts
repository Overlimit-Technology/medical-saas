/**
 * Miniatura de una imagen médica a partir de sus puntos, sin tarjeta gráfica: sirve en cualquier equipo y se puede
 * probar sin navegador. Promedia cada bloque para que los huesos finos no desaparezcan al achicar.
 */
export type PixelSource = {
  rows: number;
  columns: number;
  pixels: ArrayLike<number>;
  /** 1 = grises, 3 = RGB, 4 = RGBA. */
  components: number;
  slope?: number;
  intercept?: number;
  windowWidth?: number | null;
  windowCenter?: number | null;
  /** MONOCHROME1: el blanco y el negro vienen al revés. */
  invert?: boolean;
};

export type Thumb = { width: number; height: number; rgba: Uint8ClampedArray };

/** Tope del archivo de una miniatura (lo valida también el servidor). */
export const THUMB_MAX_BYTES = 60 * 1024;
export const THUMB_SIZE = 280;

/** Rango de brillo cuando la imagen no lo trae: descarta el 1 % más oscuro y el 1 % más claro. */
function autoWindow(values: Float64Array): { low: number; high: number } {
  const sorted = Float64Array.from(values).sort();
  const low = sorted[Math.floor(sorted.length * 0.01)] ?? 0;
  const high = sorted[Math.max(0, Math.ceil(sorted.length * 0.99) - 1)] ?? low + 1;
  return high > low ? { low, high } : { low: sorted[0] ?? 0, high: (sorted[sorted.length - 1] ?? 0) + 1 };
}

export function makeThumb(src: PixelSource, size = THUMB_SIZE): Thumb | null {
  const { rows, columns, pixels, components } = src;
  if (!(rows > 0) || !(columns > 0) || pixels.length < rows * columns * components) return null;
  const shrink = Math.max(1, Math.max(rows, columns) / size);
  const width = Math.max(1, Math.round(columns / shrink));
  const height = Math.max(1, Math.round(rows / shrink));
  const rgba = new Uint8ClampedArray(width * height * 4);
  const channels = components >= 3 ? 3 : 1;
  const mean = [new Float64Array(width * height), ...(channels === 3 ? [new Float64Array(width * height), new Float64Array(width * height)] : [])];

  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * rows) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * rows) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * columns) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * columns) / width));
      const sum = [0, 0, 0];
      let n = 0;
      // Con imágenes enormes basta una muestra de cada bloque.
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      for (let yy = y0; yy < y1; yy += stepY) {
        for (let xx = x0; xx < x1; xx += stepX) {
          const at = (yy * columns + xx) * components;
          for (let c = 0; c < channels; c++) sum[c] += pixels[at + c];
          n++;
        }
      }
      for (let c = 0; c < channels; c++) mean[c][y * width + x] = sum[c] / n;
    }
  }

  if (channels === 3) {
    for (let i = 0; i < width * height; i++) {
      for (let c = 0; c < 3; c++) rgba[i * 4 + c] = mean[c][i];
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }

  const slope = src.slope ?? 1;
  const intercept = src.intercept ?? 0;
  const gray = mean[0].map((v) => v * slope + intercept);
  const ww = src.windowWidth ?? 0;
  const { low, high } = ww > 1 && src.windowCenter != null ? { low: src.windowCenter - ww / 2, high: src.windowCenter + ww / 2 } : autoWindow(gray);
  for (let i = 0; i < gray.length; i++) {
    let v = ((gray[i] - low) / (high - low)) * 255;
    if (src.invert) v = 255 - v;
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

const DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;

/** Miniatura que llega del navegador: solo JPG de verdad y de tamaño chico. Devuelve el base64 o null. */
export function acceptThumb(value: unknown): string | null {
  if (typeof value !== "string" || value.length > THUMB_MAX_BYTES * 1.4) return null;
  const m = DATA_URL.exec(value);
  if (!m) return null;
  const b64 = m[1];
  const bytes = Math.floor((b64.length * 3) / 4);
  // FF D8 FF en base64 siempre empieza con «/9j/».
  return bytes > 100 && bytes <= THUMB_MAX_BYTES && b64.startsWith("/9j/") ? b64 : null;
}

export const thumbUrl = (b64: string) => `data:image/jpeg;base64,${b64}`;

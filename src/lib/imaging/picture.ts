/**
 * Fotos, radiografías en JPG y PDF: qué es cada archivo, cómo se llama y cómo achicarlo antes de subirlo. Sin DOM, para
 * poder probarlo. El dibujo en pantalla está en `pictureFile.ts`.
 */

/** Tope de una petición al servidor de producción (4,5 MB), con margen para el resto del formulario. */
export const REQUEST_MAX_BYTES = 4 * 1024 * 1024;
/** Lado mayor de una foto guardada: sobra para verla en grande en cualquier pantalla. */
export const PICTURE_MAX_SIDE = 3200;

export type FileType = "jpg" | "png" | "webp" | "heic" | "pdf" | "zip" | "other";

const at = (b: Uint8Array, offset: number, text: string) => Array.from(text).every((c, i) => b[offset + i] === c.charCodeAt(0));

/** Tipo real según los primeros bytes: el nombre y la extensión pueden mentir. */
export function sniffFile(b: Uint8Array): FileType {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b[0] === 0x89 && at(b, 1, "PNG")) return "png";
  if (b.length >= 12 && at(b, 0, "RIFF") && at(b, 8, "WEBP")) return "webp";
  if (b.length >= 5 && at(b, 0, "%PDF-")) return "pdf";
  if (b.length >= 4 && at(b, 0, "PK\u0003\u0004")) return "zip";
  if (b.length >= 12 && at(b, 4, "ftyp") && ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].some((m) => at(b, 8, m))) return "heic";
  return "other";
}

type CameraNotes = { orientation: number; date: string | null };

/** Lee las notas de la cámara (Exif) que empiezan en `tiff`. */
function readExif(b: Uint8Array, tiff: number): CameraNotes {
  const little = at(b, tiff, "II");
  const u16 = (o: number) => (little ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o: number) => (little ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2));
  const entries = (dir: number) => {
    const found = new Map<number, number>();
    const count = dir + 2 <= b.length ? u16(dir) : 0;
    for (let n = 0; n < count && dir + 14 + n * 12 <= b.length; n++) found.set(u16(dir + 2 + n * 12), dir + 2 + n * 12);
    return found;
  };
  const dateAt = (entry: number | undefined) => {
    if (entry === undefined) return null;
    const start = tiff + u32(entry + 8);
    const text = String.fromCharCode(...Array.from(b.subarray(start, start + 10)));
    return /^(19|20)\d\d:(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01])$/.test(text) ? text.replace(/:/g, "-") : null;
  };
  const main = entries(tiff + u32(tiff + 4));
  const turn = main.has(0x0112) ? u16(main.get(0x0112)! + 8) : 1;
  const camera = main.has(0x8769) ? entries(tiff + u32(main.get(0x8769)! + 8)) : new Map<number, number>();
  return { orientation: turn >= 1 && turn <= 8 ? turn : 1, date: dateAt(camera.get(0x9003)) ?? dateAt(main.get(0x0132)) };
}

/**
 * Lo que anotó la cámara: el giro (1 = derecha, 3 = al revés, 6 y 8 = de lado) y la fecha de la foto. El celular guarda
 * la foto acostada y anota aquí cómo mirarla; al quitar los datos de la cámara esa nota se pierde, así que antes hay que
 * enderezar la imagen. Una HEIC lleva el giro en otra parte y siempre se abre derecha: de ahí solo interesa la fecha.
 */
export function cameraNotes(b: Uint8Array): CameraNotes {
  const none = { orientation: 1, date: null };
  const type = sniffFile(b);
  if (type === "heic") {
    for (let i = b.indexOf(0x45); i >= 0; i = b.indexOf(0x45, i + 1)) {
      if (at(b, i, "Exif\0\0") && (at(b, i + 6, "II") || at(b, i + 6, "MM"))) return { orientation: 1, date: readExif(b, i + 6).date };
    }
    return none;
  }
  if (type !== "jpg") return none;
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) return none;
    const size = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && at(b, i + 4, "Exif")) return readExif(b, i + 10);
    if (size < 2) return none;
    i += 2 + size;
  }
  return none;
}

/** ¿Casi sin color? Una radiografía o una ecografía en JPG; una foto de la piel nunca lo es. */
export function looksGray(rgba: ArrayLike<number>): boolean {
  let colored = 0;
  let seen = 0;
  const step = Math.max(4, Math.floor(rgba.length / 4 / 6000) * 4);
  for (let i = 0; i + 2 < rgba.length; i += step) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    seen++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 26) colored++;
  }
  return seen > 0 && colored / seen < 0.02;
}

export function fitWithin(width: number, height: number, max: number) {
  const k = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Nombre legible a partir del archivo; vacío si es el que pone la cámara, WhatsApp o el teléfono. */
export function nameFromFile(path: string): string {
  const base = (path.split(/[\\/]/).pop() ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
  const words = base.replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(img|image|imagen|dsc[nf]?|pxl|photo|foto|picture|scan|documento?|document|archivo|file|screenshot|captura( de pantalla)?|whatsapp (image|document)|wa|adobe scan|camscanner)?[\s\d()]*(at [\s\d]*)?(wa\d+)?(am|pm)?$/i.test(words)) return "";
  if (!/[a-záéíóúñ]{3}/i.test(words) || /^[a-f0-9 ]{12,}$/i.test(words)) return "";
  // «Foto celular», «imagen paciente 2»: dicen de dónde salió, no qué muestra.
  if (/^(foto|fotos|imagen|imágenes|image|photo|picture)s?( (del?|la|el|mi|celular|cel|teléfono|telefono|cámara|camara|iphone|android|whatsapp|paciente|nueva?|final|copia|editada?|\(?\d+\)?))*$/i.test(words)) return "";
  const lower = words === words.toUpperCase() ? words.toLowerCase() : words;
  return (lower.charAt(0).toUpperCase() + lower.slice(1)).slice(0, 80);
}

/** Manuales y licencias que traen los CD junto al informe: se ofrecen sin marcar. */
export const looksLikeManual = (path: string) =>
  /(manual|read ?me|le[eé]me|ayuda|help|gu[ií]a|guide|licen[sc]|instruc|viewer|visor|t[eé]rminos|terms|copyright|about|quick ?start)/i.test(path.replace(/[_-]+/g, " "));

/** Al que más se parece por carpeta: el informe suele venir al lado de sus imágenes. */
export function closestPath<T>(path: string, options: Array<{ path: string; value: T }>): T | null {
  const parts = path.split("/");
  let best: { shared: number; value: T } | null = null;
  for (const o of options) {
    const other = o.path.split("/");
    let shared = 0;
    while (shared < Math.min(parts.length, other.length) - 1 && parts[shared] === other[shared]) shared++;
    if (!best || shared > best.shared) best = { shared, value: o.value };
  }
  return best?.value ?? null;
}

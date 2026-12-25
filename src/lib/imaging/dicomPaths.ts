/**
 * PA18 · Reglas del importador que valen en el navegador y en las pruebas: rutas de ZIP seguras, archivos que se
 * ignoran (visores y autorun de los CD) y topes contra bombas ZIP.
 */

/** Tope de entradas de un ZIP. */
export const ZIP_MAX_ENTRIES = 5000;
/** Tope descomprimido total de un ZIP (además del espacio libre de la sede). */
export const ZIP_MAX_TOTAL_BYTES = 2 * 1024 ** 3;
/** Razón de compresión máxima por archivo: más que esto es sospechoso (bomba ZIP). */
export const ZIP_MAX_RATIO = 200;
/** Tope por instancia: lo que acepta el almacenamiento privado para un archivo. */
export const DICOM_MAX_INSTANCE_BYTES = 100 * 1024 * 1024;
/** Tope de instancias por estudio en una importación. */
export const DICOM_MAX_INSTANCES = 4000;

const IGNORED_NAME = /(^|\/)(autorun\.inf|desktop\.ini|thumbs\.db|\.ds_store)$/i;
const IGNORED_EXT = /\.(exe|dll|msi|bat|cmd|com|sh|app|dmg|jar|js|html?|htm|css|txt|pdf|xml|ini|inf|ico|jpg|jpeg|png|gif|bmp|ocx|sys|cab|chm|hlp|lnk|url|cfg|log)$/i;

/** True si el archivo es parte de un visor del CD u otro archivo que no hay que leer. */
export function isIgnoredMediaFile(path: string): boolean {
  const p = path.replace(/\\/g, "/");
  if (IGNORED_NAME.test(p)) return true;
  if (/(^|\/)(__MACOSX)(\/|$)/i.test(p) || /(^|\/)\._/.test(p)) return true;
  return IGNORED_EXT.test(p);
}

/** Lo que además de las imágenes médicas interesa de un CD o de lo que se elige: el informe en PDF y las fotos. */
export const isPdfPath = (path: string) => /\.pdf$/i.test(path);
export const isPicturePath = (path: string) => /\.(jpe?g|png|webp|heic|heif)$/i.test(path);
export function isIgnoredUpload(path: string): boolean {
  if (!isPdfPath(path) && !isPicturePath(path)) return isIgnoredMediaFile(path);
  // «._informe.pdf» y la carpeta __MACOSX son restos de Mac, no archivos de verdad.
  return isIgnoredMediaFile(path.replace(/\.[a-z0-9]+$/i, ""));
}

/**
 * Ruta de una entrada de ZIP saneada, o null si hay que descartarla: absolutas, con «..», con letra de unidad,
 * carpetas, o archivos de visores del CD.
 */
export function safeZipPath(name: string, ignored: (path: string) => boolean = isIgnoredMediaFile): string | null {
  const p = name.replace(/\\/g, "/");
  if (!p || p.endsWith("/")) return null;
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  const parts = p.split("/");
  if (parts.some((x) => x === ".." || x === ".")) return null;
  if (ignored(p)) return null;
  return parts.filter(Boolean).join("/");
}

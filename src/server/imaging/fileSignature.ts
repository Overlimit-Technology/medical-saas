/**
 * PA14 · Validación de archivos de imagenología por su firma de bytes (no por la extensión ni por el
 * Content-Type que manda el navegador, que se pueden falsificar).
 */
export const MAX_IMAGING_BYTES = 25 * 1024 * 1024;

export type ImagingFileType = { mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; ext: "jpg" | "png" | "webp" | "pdf" };

export const HEIC_MESSAGE =
  "Las fotos HEIC del iPhone no se pueden subir todavía. En el iPhone, ve a Ajustes › Cámara › Formatos y elige «Más compatible», o compártela como JPG.";
export const UNSUPPORTED_MESSAGE = "Solo se pueden subir imágenes JPG, PNG o WebP, o documentos PDF.";
export const DICOM_MESSAGE =
  "Los estudios DICOM todavía no se pueden subir aquí. Mientras tanto, súbelo como PDF o imagen exportada desde el equipo.";
export const DICOM_CODE = "DICOM_USE_IMPORTER";
export const TOO_BIG_MESSAGE = "El archivo pesa más de 25 MB. Reduce su tamaño e inténtalo de nuevo.";

const startsWith = (buf: Uint8Array, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);
const ascii = (buf: Uint8Array, from: number, to: number) => String.fromCharCode(...Array.from(buf.subarray(from, to)));

/** Tipo real del archivo según sus primeros bytes, o null si no es uno de los permitidos. */
export function detectImagingType(buf: Uint8Array): ImagingFileType | null {
  if (buf.length >= 3 && startsWith(buf, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.length >= 8 && startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (buf.length >= 12 && ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (buf.length >= 5 && ascii(buf, 0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/** HEIC/HEIF (fotos del iPhone): caja ISO-BMFF "ftyp" con una marca heic/heix/hevc/mif1/msf1. */
export function isHeic(buf: Uint8Array): boolean {
  if (buf.length < 12 || ascii(buf, 4, 8) !== "ftyp") return false;
  return ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(ascii(buf, 8, 12));
}

/** DICOM Part 10: preámbulo de 128 bytes y la marca "DICM". */
export function isDicom(buf: Uint8Array): boolean {
  return buf.length >= 132 && ascii(buf, 128, 132) === "DICM";
}

export type ImagingValidation = { ok: true; type: ImagingFileType } | { ok: false; status: 413 | 415 | 400; error: string; code?: string };

export function validateImagingFile(buf: Uint8Array): ImagingValidation {
  if (buf.length === 0) return { ok: false, status: 400, error: "El archivo está vacío." };
  if (buf.length > MAX_IMAGING_BYTES) return { ok: false, status: 413, error: TOO_BIG_MESSAGE };
  if (isHeic(buf)) return { ok: false, status: 415, error: HEIC_MESSAGE, code: "HEIC_NOT_SUPPORTED" };
  if (isDicom(buf)) return { ok: false, status: 415, error: DICOM_MESSAGE, code: DICOM_CODE };
  const type = detectImagingType(buf);
  return type ? { ok: true, type } : { ok: false, status: 415, error: UNSUPPORTED_MESSAGE };
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Carpeta privada de la imagen: clinics/{clinicId}/patients/{patientId}. Los ids se validan (sin "/" ni ".."). */
export function imagingFolder(clinicId: string, patientId: string): string {
  if (!SAFE_ID.test(clinicId) || !SAFE_ID.test(patientId)) throw new Error("Identificador inválido para la carpeta de imagenología.");
  return `clinics/${clinicId}/patients/${patientId}`;
}

/** ¿La clave guardada pertenece a esa sede y paciente? (impide registrar el archivo de otra sede). */
export function storageKeyBelongsTo(storageKey: string, clinicId: string, patientId: string): boolean {
  const prefix = `${imagingFolder(clinicId, patientId)}/`;
  return storageKey.startsWith(prefix) && /^[A-Za-z0-9_-]+$/.test(storageKey.slice(prefix.length));
}

/** PA14 · Tipo de estudio: foto clínica, radiografía, examen en PDF o DICOM. */
export const IMAGING_KINDS = ["PHOTO", "XRAY", "EXAM_PDF", "DICOM"] as const;
export type ImagingKind = (typeof IMAGING_KINDS)[number];
export const IMAGING_KIND_LABEL: Record<ImagingKind, string> = { PHOTO: "Foto clínica", XRAY: "Radiografía o imagen", EXAM_PDF: "Examen en PDF", DICOM: "DICOM" };

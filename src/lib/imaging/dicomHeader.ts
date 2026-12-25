import * as dicomParser from "dicom-parser";

/**
 * PA18 · Lectura de encabezados DICOM (sin píxeles). La usan el importador del navegador (agrupar y verificar antes
 * de subir) y el servidor (validar cada instancia ya subida). No depende de Node ni del DOM.
 */

/** Media Storage SOP Class del DICOMDIR: es un índice del CD, no una imagen. */
export const DICOMDIR_SOP_CLASS = "1.2.840.10008.1.3.10";

/**
 * SOP Classes que no se aceptan como imagen del estudio: índices, reportes estructurados, PDF encapsulados,
 * presentaciones y formas de onda. El visor no los muestra y no tienen que ocupar espacio.
 */
const BLOCKED_SOP_PREFIXES = [
  DICOMDIR_SOP_CLASS,
  "1.2.840.10008.5.1.4.1.1.88.", // reportes estructurados (SR)
  "1.2.840.10008.5.1.4.1.1.104.", // documentos encapsulados (PDF, CDA)
  "1.2.840.10008.5.1.4.1.1.11.", // estados de presentación
  "1.2.840.10008.5.1.4.1.1.9.", // formas de onda (ECG)
  "1.2.840.10008.5.1.4.1.1.66", // registros espaciales y segmentaciones
  "1.2.840.10008.5.1.4.1.1.481.", // radioterapia
];

export function isViewableSopClass(sopClassUid: string | null | undefined): boolean {
  if (!sopClassUid) return false;
  return !BLOCKED_SOP_PREFIXES.some((p) => sopClassUid === p || sopClassUid.startsWith(p));
}

/** Informe del radiólogo guardado como PDF dentro de un archivo DICOM. */
export const isEncapsulatedPdf = (sopClassUid: string | null | undefined) => sopClassUid === "1.2.840.10008.5.1.4.1.1.104.1";
/** Informe en un formato propio de los centros de imágenes: Zensya no lo muestra, pero hay que decirlo. */
export const isStructuredReport = (sopClassUid: string | null | undefined) => Boolean(sopClassUid?.startsWith("1.2.840.10008.5.1.4.1.1.88."));

/** Saca el PDF que viene dentro del archivo DICOM, o null si no hay uno de verdad. */
export function encapsulatedPdf(bytes: Uint8Array): Uint8Array | null {
  try {
    const el = dicomParser.parseDicom(bytes).elements.x00420011;
    if (!el || el.length <= 5) return null;
    const pdf = bytes.slice(el.dataOffset, el.dataOffset + el.length);
    return String.fromCharCode(...Array.from(pdf.subarray(0, 5))) === "%PDF-" ? pdf : null;
  } catch {
    return null;
  }
}

export type DicomPatient = { name: string | null; id: string | null; otherIds: string[]; birthDate: string | null; sex: string | null };

export type DicomHeader = {
  sopClassUid: string | null;
  sopInstanceUid: string | null;
  studyInstanceUid: string | null;
  seriesInstanceUid: string | null;
  transferSyntaxUid: string | null;
  modality: string | null;
  studyDate: string | null; // AAAAMMDD
  studyDescription: string | null;
  seriesDescription: string | null;
  bodyPart: string | null;
  accessionNumber: string | null;
  institution: string | null;
  seriesNumber: number | null;
  instanceNumber: number | null;
  rows: number | null;
  columns: number | null;
  frames: number;
  hasPixelData: boolean;
  patient: DicomPatient;
};

/** True si los bytes tienen el preámbulo DICOM Part 10 («DICM» en el byte 128). */
export function hasDicmPreamble(bytes: Uint8Array): boolean {
  return bytes.length >= 132 && bytes[128] === 0x44 && bytes[129] === 0x49 && bytes[130] === 0x43 && bytes[131] === 0x4d;
}

/**
 * Texto de un elemento según el juego de caracteres del archivo: UTF-8 si declara ISO_IR 192, si no Latin-1
 * (ISO_IR 100, el más común en Chile). dicom-parser por sí solo lo lee siempre como Latin-1.
 */
function text(ds: dicomParser.DataSet, tag: string, utf8: boolean): string | null {
  const el = ds.elements[tag];
  if (!el || !el.length) return null;
  const raw = ds.byteArray.subarray(el.dataOffset, el.dataOffset + el.length);
  const s = utf8 ? new TextDecoder("utf-8").decode(raw) : Array.from(raw, (b) => String.fromCharCode(b)).join("");
  return clean(s);
}

const clean = (v: string | undefined | null) => {
  const s = (v ?? "").replace(/\0/g, "").trim();
  return s ? s : null;
};

function intOrNull(ds: dicomParser.DataSet, tag: string): number | null {
  const s = clean(ds.string(tag));
  if (!s) return null;
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

function us(ds: dicomParser.DataSet, tag: string): number | null {
  if (!ds.elements[tag]) return null;
  const n = ds.uint16(tag);
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/**
 * Lee el encabezado. `untilPixelData` corta antes de (7FE0,0010) para no cargar la imagen. Acepta archivos con
 * preámbulo y, si no lo tienen, los antiguos sin preámbulo en Implicit VR Little Endian. Devuelve null si no es DICOM.
 */
export function parseDicomHeader(bytes: Uint8Array, opts: { untilPixelData?: boolean } = {}): DicomHeader | null {
  let ds: dicomParser.DataSet;
  try {
    const options = opts.untilPixelData === false ? {} : { untilTag: "x7fe00010" };
    if (hasDicmPreamble(bytes)) {
      ds = dicomParser.parseDicom(bytes, options);
    } else {
      // Sin preámbulo: solo se aceptan si de verdad parecen DICOM (UID de estudio y SOP presentes).
      ds = dicomParser.parseDicom(bytes, { ...options, TransferSyntaxUID: "1.2.840.10008.1.2" });
    }
  } catch {
    return null;
  }
  const sopClassUid = clean(ds.string("x00080016")) ?? clean(ds.string("x00020002"));
  const sopInstanceUid = clean(ds.string("x00080018")) ?? clean(ds.string("x00020003"));
  const studyInstanceUid = clean(ds.string("x0020000d"));
  if (!hasDicmPreamble(bytes) && (!sopInstanceUid || !studyInstanceUid)) return null;

  const utf8 = /ISO_IR 192/i.test(ds.string("x00080005") ?? "");
  const otherIds: string[] = [];
  const other = clean(ds.string("x00101000"));
  if (other) otherIds.push(...other.split("\\").map((x) => x.trim()).filter(Boolean));
  const seq = ds.elements.x00101002?.items ?? [];
  for (const item of seq) {
    const id = clean(item.dataSet?.string("x00100020"));
    if (id) otherIds.push(id);
  }

  return {
    sopClassUid,
    sopInstanceUid,
    studyInstanceUid,
    seriesInstanceUid: clean(ds.string("x0020000e")),
    transferSyntaxUid: clean(ds.string("x00020010")) ?? (hasDicmPreamble(bytes) ? null : "1.2.840.10008.1.2"),
    modality: clean(ds.string("x00080060")),
    studyDate: clean(ds.string("x00080020")),
    studyDescription: text(ds, "x00081030", utf8),
    seriesDescription: text(ds, "x0008103e", utf8),
    bodyPart: clean(ds.string("x00180015")),
    accessionNumber: clean(ds.string("x00080050")),
    institution: text(ds, "x00080080", utf8),
    seriesNumber: intOrNull(ds, "x00200011"),
    instanceNumber: intOrNull(ds, "x00200013"),
    rows: us(ds, "x00280010"),
    columns: us(ds, "x00280011"),
    frames: intOrNull(ds, "x00280008") ?? 1,
    hasPixelData: Boolean(ds.elements.x7fe00010),
    patient: {
      name: text(ds, "x00100010", utf8),
      id: clean(ds.string("x00100020")),
      otherIds,
      birthDate: clean(ds.string("x00100030")),
      sex: clean(ds.string("x00100040")),
    },
  };
}

/** AAAAMMDD → AAAA-MM-DD (o null si no es una fecha válida). */
export function dicomDateToIso(value: string | null | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec((value ?? "").trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}

/** Nombre DICOM («APELLIDO^NOMBRE^…») legible: «Nombre Apellido». */
export function dicomNameToDisplay(value: string | null | undefined): string {
  const parts = (value ?? "").split("=")[0].split("^").map((x) => x.trim()).filter(Boolean);
  if (parts.length === 0) return "";
  const [family, given, middle] = parts;
  return [given, middle, family].filter(Boolean).join(" ");
}

/** UID DICOM válido: dígitos y puntos, hasta 64 caracteres. */
export function isDicomUid(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64 && /^[0-9]+(\.[0-9]+)*$/.test(value);
}

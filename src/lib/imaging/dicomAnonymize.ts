import * as dicomParser from "dicom-parser";

/**
 * PA18 · Exportación anonimizada de una imagen DICOM. Se reemplaza en el mismo lugar el valor de cada elemento que
 * identifica al paciente, a quien lo atendió o a la institución (mismo largo, así no se rehace el archivo y la imagen
 * queda intacta): los nombres pasan a «ANONIMO» y el resto a espacios. Se revisan también las secuencias anidadas.
 *
 * Límite conocido: si la imagen trae el nombre «quemado» en los píxeles (BurnedInAnnotation = YES), eso no se puede
 * borrar aquí; se informa para avisar al usuario.
 */
export const IDENTIFYING_TAGS: Record<string, string> = {
  x00100010: "Nombre del paciente",
  x00100020: "ID del paciente",
  x00100021: "Emisor del ID",
  x00100030: "Fecha de nacimiento",
  x00100032: "Hora de nacimiento",
  x00100040: "Sexo",
  x00101000: "Otros ID",
  x00101001: "Otros nombres",
  x00101005: "Nombre de nacimiento",
  x00101010: "Edad",
  x00101020: "Estatura",
  x00101030: "Peso",
  x00101040: "Dirección",
  x00101060: "Nombre de la madre",
  x00102154: "Teléfonos",
  x00102160: "Grupo étnico",
  x00104000: "Comentarios del paciente",
  x00080050: "N.º de acceso",
  x00080080: "Institución",
  x00080081: "Dirección de la institución",
  x00080090: "Médico derivador",
  x00080092: "Dirección del médico derivador",
  x00080094: "Teléfono del médico derivador",
  x00081048: "Médico del registro",
  x00081050: "Médico que realizó",
  x00081060: "Médico que informó",
  x00081070: "Operador",
  x00200010: "ID del estudio",
  x00321032: "Médico solicitante",
  x00380010: "ID de admisión",
  x00400006: "Médico del procedimiento",
};

const NAME_TAGS = new Set(["x00100010", "x00101001", "x00101005", "x00101060", "x00080090", "x00081048", "x00081050", "x00081060", "x00081070", "x00321032", "x00400006"]);
const DEFLATED = "1.2.840.10008.1.2.1.99";

export class AnonymizeError extends Error {}

export type AnonymizeResult = { bytes: Uint8Array; cleared: string[]; burnedIn: boolean };

/** Devuelve una copia del archivo sin datos que identifiquen al paciente. No modifica `input`. */
export function anonymizeDicom(input: Uint8Array): AnonymizeResult {
  const bytes = new Uint8Array(input);
  let ds: dicomParser.DataSet;
  try {
    const meta = dicomParser.readPart10Header(bytes);
    if ((meta.string("x00020010") ?? "").replace(/\0/g, "").trim() === DEFLATED) throw new AnonymizeError("Este archivo viene comprimido de una forma que no permite anonimizarlo aquí.");
    ds = dicomParser.parseDicom(bytes, { untilTag: "x7fe00010" });
  } catch (e) {
    if (e instanceof AnonymizeError) throw e;
    throw new AnonymizeError("El archivo no es un DICOM válido.");
  }

  const cleared = new Set<string>();
  const visit = (set: dicomParser.DataSet) => {
    for (const [tag, el] of Object.entries(set.elements)) {
      if (el.items?.length) {
        for (const item of el.items) if (item.dataSet) visit(item.dataSet);
        continue;
      }
      if (!IDENTIFYING_TAGS[tag] || !el.length || el.dataOffset == null) continue;
      const start = el.dataOffset;
      const end = start + el.length;
      if (end > bytes.length) continue;
      const fill = NAME_TAGS.has(tag) ? "ANONIMO" : "";
      for (let i = start; i < end; i++) {
        const k = i - start;
        bytes[i] = k < fill.length ? fill.charCodeAt(k) : 0x20;
      }
      cleared.add(IDENTIFYING_TAGS[tag]);
    }
  };
  visit(ds);
  const burnedIn = /YES/i.test(ds.string("x00280301") ?? "");
  return { bytes, cleared: Array.from(cleared), burnedIn };
}

/**
 * Nombres que ve la persona. El archivo trae siglas («CR», «MR»); en pantalla siempre va la palabra.
 */
const NAME: Record<string, string> = {
  CR: "Radiografía",
  DX: "Radiografía",
  RG: "Radiografía",
  RF: "Radioscopía",
  CT: "Escáner",
  MR: "Resonancia",
  US: "Ecografía",
  IVUS: "Ecografía",
  MG: "Mamografía",
  PX: "Panorámica dental",
  IO: "Radiografía dental",
  XA: "Angiografía",
  NM: "Medicina nuclear",
  PT: "PET",
  BMD: "Densitometría",
  OP: "Foto de ojo",
  OPT: "Corte de retina",
  ES: "Endoscopía",
  XC: "Fotografía",
  GM: "Fotografía",
  SC: "Imagen escaneada",
  OT: "Imagen",
};

export const modalityName = (code: string | null | undefined) => NAME[(code ?? "").trim().toUpperCase()] ?? "Imagen";

/** Tipo del estudio completo: las palabras distintas, sin repetir. «CR» + «SR» = «Radiografía». */
export function studyTypeName(modalities: string[] | null | undefined): string {
  const known = Array.from(new Set((modalities ?? []).map((m) => m.trim().toUpperCase()).filter((m) => m && NAME[m] && m !== "OT" && m !== "SC").map((m) => NAME[m])));
  if (known.length) return known.join(" y ");
  return modalityName(modalities?.[0]);
}

/** Tomografía: sus valores son densidades conocidas (HU), así que sirven «Pulmón», «Hueso» y medir densidad. */
export const isScanner = (code: string | null | undefined) => (code ?? "").trim().toUpperCase() === "CT";
/** Escáner y resonancia: series de cortes, las únicas que se pueden mirar en tres planos. */
export const hasSlices = (code: string | null | undefined) => ["CT", "MR"].includes((code ?? "").trim().toUpperCase());
/** Radiografías: suelen venir de a dos (de frente y de lado) y se miran juntas. */
export const isXray = (code: string | null | undefined) => ["CR", "DX", "RG", "MG", "PX", "IO"].includes((code ?? "").trim().toUpperCase());

export type ImageKind = "PHOTO" | "XRAY" | "EXAM_PDF" | "DICOM";

/** Tipo de una fila de la ficha: «Escáner», «Foto clínica», «Radiografía o imagen» o «Examen en PDF». */
export function imageTypeName(row: { kind?: string | null; dicom?: { modalities: string[] } | null }): string {
  if (row.kind === "PHOTO") return "Foto clínica";
  if (row.kind === "EXAM_PDF") return "Examen en PDF";
  if (row.kind === "DICOM") return studyTypeName(row.dicom?.modalities);
  return "Radiografía o imagen";
}

/** Nombre para mostrar un estudio: su descripción, o el tipo si el centro no escribió nada útil. */
export function studyTitle(description: string | null | undefined, modalities: string[] | null | undefined): string {
  const d = (description ?? "").trim();
  if (!d || /^(estudio( dicom)?|study|unnamed|sin descripci[oó]n)$/i.test(d)) return studyTypeName(modalities);
  // Los centros escriben todo en mayúsculas: se baja a minúscula normal y se respeta lo que ya venía bien.
  if (d !== d.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]{4}/.test(d)) return d;
  const text = d.toLowerCase().replace(/[a-záéíóúñü0-9]+/g, (w) => (SIGLAS.has(w) ? w.toUpperCase() : TILDES[w] ?? w));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Siglas que se leen como tales y partes del cuerpo que los equipos escriben sin tilde. */
const SIGLAS = new Set(["tc", "rm", "tac", "ap", "pa", "t1", "t2", "pet", "uci", "dr", "cr"]);
const TILDES: Record<string, string> = { torax: "tórax", craneo: "cráneo", munon: "muñón", muneca: "muñeca", clavicula: "clavícula", falange: "falange", cadera: "cadera", panoramica: "panorámica", mamografia: "mamografía", radiografia: "radiografía", ecografia: "ecografía", oseo: "óseo", rx: "Rx" };

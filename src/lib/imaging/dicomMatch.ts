import { isValidRun } from "@/lib/run";
import type { DicomPatient } from "@/lib/imaging/dicomHeader";
import { dicomDateToIso } from "@/lib/imaging/dicomHeader";

/**
 * PA18 · Puntaje de coincidencia entre el paciente del encabezado DICOM y el de la ficha (0 a 100).
 * Lo calcula el navegador para mostrarlo y el servidor de nuevo antes de guardar (el del navegador no vale).
 *
 * - RUT (fuerte, 40): desde PatientID u OtherPatientIDs, normalizado y con dígito verificador válido.
 * - Nombre (medio, 30 completo o 15 parcial): sin tildes, «^» como espacio, palabras en cualquier orden.
 * - Fecha de nacimiento exacta (media, 25) y sexo (débil, 5).
 * - Un RUT válido que NO es el del paciente deja el puntaje en 30 como máximo: es otra persona.
 */
export const MATCH_SUGGEST = 90;
export const MATCH_WARN = 60;

export type MatchLevel = "ok" | "warn" | "block";
export type MatchDetail = {
  score: number;
  level: MatchLevel;
  rut: "match" | "mismatch" | "absent";
  name: "full" | "partial" | "none" | "absent";
  birthDate: "match" | "mismatch" | "absent";
  sex: "match" | "mismatch" | "absent";
};

export type FichaPatient = { run: string | null; firstName: string; lastName: string; secondLastName?: string | null; birthDate: string | Date | null; gender: string | null };

const normRun = (v: string) => v.toUpperCase().replace(/[^0-9K]/g, "");

export function normalizeNameTokens(value: string): string[] {
  return value
    .split("=")[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\^/g, " ")
    .toLowerCase()
    .replace(/[^a-zñ ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function sexOf(value: string | null | undefined): "M" | "F" | null {
  const v = (value ?? "").trim().toUpperCase();
  if (!v) return null;
  if (["M", "MALE", "MASCULINO", "HOMBRE", "H"].includes(v)) return "M";
  if (["F", "FEMALE", "FEMENINO", "MUJER"].includes(v)) return "F";
  return null;
}

function isoDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return m ? m[1] : null;
}

export const matchLevel = (score: number): MatchLevel => (score >= MATCH_SUGGEST ? "ok" : score >= MATCH_WARN ? "warn" : "block");

export function scorePatientMatch(dicom: DicomPatient, patient: FichaPatient): MatchDetail {
  let score = 0;

  // RUT: el primero válido entre PatientID y OtherPatientIDs.
  const candidates = [dicom.id, ...dicom.otherIds].filter((x): x is string => Boolean(x)).map(normRun).filter((x) => isValidRun(x));
  const fichaRun = patient.run ? normRun(patient.run) : "";
  let rut: MatchDetail["rut"] = "absent";
  if (candidates.length > 0) {
    rut = fichaRun && candidates.includes(fichaRun) ? "match" : "mismatch";
    if (rut === "match") score += 40;
  }

  let name: MatchDetail["name"] = "absent";
  const dTokens = new Set(normalizeNameTokens(dicom.name ?? ""));
  if (dTokens.size > 0) {
    const pTokens = new Set(normalizeNameTokens([patient.firstName, patient.lastName, patient.secondLastName ?? ""].join(" ")));
    const overlap = Array.from(dTokens).filter((t) => pTokens.has(t)).length;
    const lastNames = normalizeNameTokens(patient.lastName);
    const dInP = Array.from(dTokens).every((t) => pTokens.has(t));
    const pInD = Array.from(pTokens).every((t) => dTokens.has(t));
    if (overlap >= 2 && (dInP || pInD)) {
      name = "full";
      score += 30;
    } else if (overlap >= 2 || (overlap === 1 && lastNames.some((t) => dTokens.has(t)))) {
      name = "partial";
      score += 15;
    } else {
      name = "none";
    }
  }

  let birthDate: MatchDetail["birthDate"] = "absent";
  const dBirth = dicomDateToIso(dicom.birthDate);
  const pBirth = isoDate(patient.birthDate);
  if (dBirth && pBirth) {
    birthDate = dBirth === pBirth ? "match" : "mismatch";
    if (birthDate === "match") score += 25;
  }

  let sex: MatchDetail["sex"] = "absent";
  const dSex = sexOf(dicom.sex);
  const pSex = sexOf(patient.gender);
  if (dSex && pSex) {
    sex = dSex === pSex ? "match" : "mismatch";
    if (sex === "match") score += 5;
  }

  if (rut === "mismatch") score = Math.min(score, 30);
  score = Math.max(0, Math.min(100, score));
  return { score, level: matchLevel(score), rut, name, birthDate, sex };
}

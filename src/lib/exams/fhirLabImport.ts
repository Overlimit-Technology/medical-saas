/**
 * F-023 · Leer un resultado de laboratorio en FHIR R4 (JSON): Bundle, DiagnosticReport (con o sin `contained`) u
 * Observation suelta. Devuelve las filas del formulario de resultado; no guarda nada. Sin base de datos ni red:
 * corre en el navegador, así el archivo no viaja hasta que la persona revisa y guarda.
 */
import { MAX_RESULT_VALUES, type ResultValue } from "./examOrders";

type Json = Record<string, unknown>;
export type FhirLabImport = {
  values: ResultValue[];
  notes: string | null;
  outOfRange: boolean;
  /** RUN y nombre que trae el archivo, para compararlos con el paciente (si vienen). */
  patient: { run: string | null; name: string | null };
  issued: string | null;
  skipped: number;
};

export class FhirImportError extends Error {}

const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const fmt = (n: number) => String(n).replace(".", ",");

function conceptText(v: unknown): string | null {
  const c = obj(v);
  if (!c) return null;
  const coding = arr(c.coding).map(obj).filter(Boolean) as Json[];
  return str(c.text) ?? str(coding[0]?.display) ?? str(coding[0]?.code);
}

function quantity(q: Json | null): { value: string; unit: string | null } | null {
  if (!q) return null;
  const n = num(q.value);
  if (n === null) return null;
  const comparator = str(q.comparator) ?? "";
  return { value: `${comparator}${fmt(n)}`, unit: str(q.unit) ?? str(q.code) };
}

function valueOf(o: Json): { value: string; unit: string | null } | null {
  const q = quantity(obj(o.valueQuantity));
  if (q) return q;
  if (str(o.valueString)) return { value: str(o.valueString)!, unit: null };
  if (num(o.valueInteger) !== null) return { value: String(o.valueInteger), unit: null };
  if (typeof o.valueBoolean === "boolean") return { value: o.valueBoolean ? "Sí" : "No", unit: null };
  const cc = conceptText(o.valueCodeableConcept);
  if (cc) return { value: cc, unit: null };
  const range = obj(o.valueRange);
  if (range) {
    const low = quantity(obj(range.low));
    const high = quantity(obj(range.high));
    if (low || high) return { value: `${low?.value ?? ""}–${high?.value ?? ""}`, unit: low?.unit ?? high?.unit ?? null };
  }
  const ratio = obj(o.valueRatio);
  if (ratio) {
    const a = quantity(obj(ratio.numerator));
    const b = quantity(obj(ratio.denominator));
    if (a && b) return { value: `${a.value}/${b.value}`, unit: a.unit };
  }
  const absent = conceptText(o.dataAbsentReason);
  if (absent) return { value: `Sin dato (${absent})`, unit: null };
  return null;
}

function rangeOf(o: Json): { text: string | null; low: number | null; high: number | null } {
  const r = obj(arr(o.referenceRange)[0]);
  if (!r) return { text: null, low: null, high: null };
  const low = num(obj(r.low)?.value);
  const high = num(obj(r.high)?.value);
  const text = str(r.text) ?? (low !== null && high !== null ? `${fmt(low)}–${fmt(high)}` : high !== null ? `< ${fmt(high)}` : low !== null ? `> ${fmt(low)}` : null);
  return { text, low, high };
}

const HIGH = new Set(["H", "HH", "HU", ">"]);
const LOW = new Set(["L", "LL", "LU", "<"]);
const ABNORMAL = new Set(["A", "AA", "POS", "DET", "R", "W", "CRIT"]);

function flagOf(o: Json, value: string, range: { low: number | null; high: number | null }): ResultValue["flag"] {
  for (const interp of arr(o.interpretation)) {
    for (const coding of arr(obj(interp)?.coding)) {
      const code = (str(obj(coding)?.code) ?? "").toUpperCase();
      if (HIGH.has(code)) return "HIGH";
      if (LOW.has(code)) return "LOW";
      if (ABNORMAL.has(code)) return "ABNORMAL";
      if (code === "N") return null;
    }
  }
  // Sin interpretación: se compara con el rango si el valor es un número simple.
  const n = Number(value.replace(",", "."));
  if (!Number.isFinite(n) || !/^-?\d+([.,]\d+)?$/.test(value)) return null;
  if (range.high !== null && n > range.high) return "HIGH";
  if (range.low !== null && n < range.low) return "LOW";
  return null;
}

function rowsOf(o: Json, prefix: string | null): ResultValue[] {
  const name = conceptText(o.code);
  const components = arr(o.component).map(obj).filter(Boolean) as Json[];
  const rows: ResultValue[] = [];
  const own = valueOf(o);
  if (own && name) {
    const range = rangeOf(o);
    rows.push({ name: clip(prefix ? `${prefix} · ${name}` : name, 120), value: clip(own.value, 120), unit: own.unit ? clip(own.unit, 30) : null, range: range.text ? clip(range.text, 60) : null, flag: flagOf(o, own.value, range) });
  }
  for (const c of components) rows.push(...rowsOf(c, name));
  return rows;
}

const RUN = /^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/;
/** Deja el RUN como 12345678-K para comparar. */
export function normalizeRun(run: string | null | undefined) {
  const t = (run ?? "").replace(/[.\s]/g, "").toUpperCase();
  return /^\d{7,8}-[\dK]$/.test(t) ? t : null;
}

/** 12345678-5 → 12.345.678-5 */
export function formatRun(run: string) {
  const [body, dv] = run.split("-");
  return `${body.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`;
}

function patientOf(resources: Json[], report: Json | null) {
  const patient = resources.find((r) => r.resourceType === "Patient") ?? null;
  const ids = [...arr(patient?.identifier), ...(obj(obj(report?.subject)?.identifier) ? [obj(obj(report?.subject)?.identifier)] : [])].map(obj).filter(Boolean) as Json[];
  const run = ids.map((i) => str(i.value)).find((v) => v !== null && RUN.test(v.replace(/\s/g, ""))) ?? null;
  const nameObj = obj(arr(patient?.name)[0]);
  const name = str(nameObj?.text) ?? ([...arr(nameObj?.given).map(str), str(nameObj?.family)].filter(Boolean).join(" ") || null) ?? str(obj(report?.subject)?.display);
  return { run: normalizeRun(run), name };
}

export function parseFhirLab(input: unknown): FhirLabImport {
  const root = obj(input);
  if (!root || typeof root.resourceType !== "string") throw new FhirImportError("El archivo no es FHIR: falta «resourceType».");
  let resources: Json[];
  if (root.resourceType === "Bundle") resources = arr(root.entry).map((e) => obj(obj(e)?.resource)).filter(Boolean) as Json[];
  else resources = [root];
  const report = resources.find((r) => r.resourceType === "DiagnosticReport") ?? null;
  if (report) resources = [...resources, ...(arr(report.contained).map(obj).filter(Boolean) as Json[])];

  let observations = resources.filter((r) => r.resourceType === "Observation");
  // Si el informe lista sus resultados, se respeta ese orden.
  const refs = arr(report?.result).map((r) => str(obj(r)?.reference)).filter(Boolean) as string[];
  if (refs.length) {
    const byId = new Map(observations.map((o) => [String(o.id ?? ""), o]));
    const ordered = refs.map((ref) => byId.get(ref.replace(/^#/, "").split("/").pop() ?? "")).filter(Boolean) as Json[];
    if (ordered.length) observations = [...ordered, ...observations.filter((o) => !ordered.includes(o))];
  }
  // Un panel (hasMember) no es un valor: sus miembros ya están en la lista.
  observations = observations.filter((o) => !arr(o.hasMember).length || valueOf(o) !== null);
  if (!observations.length) throw new FhirImportError("El archivo no trae resultados (Observation).");

  const all = observations.flatMap((o) => rowsOf(o, null));
  if (!all.length) throw new FhirImportError("Los resultados del archivo no traen valores que se puedan leer.");
  const values = all.slice(0, MAX_RESULT_VALUES);
  const issued = str(report?.issued) ?? str(report?.effectiveDateTime) ?? str(observations[0]?.issued) ?? str(observations[0]?.effectiveDateTime);
  const notes = [str(report?.conclusion), ...observations.flatMap((o) => arr(o.note).map((n) => str(obj(n)?.text)))].filter(Boolean).join("\n") || null;
  return {
    values,
    notes: notes ? clip(notes, 2000) : null,
    outOfRange: values.some((v) => v.flag !== null),
    patient: patientOf(resources, report),
    issued,
    skipped: all.length - values.length,
  };
}

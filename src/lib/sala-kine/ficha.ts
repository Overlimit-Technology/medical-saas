/**
 * Rediseño fase 4 · Ficha corta de la sala de kinesiología. Lógica pura, compartida por la pantalla, el servidor y las
 * pruebas: qué se anota en una sesión, qué es obligatorio para cerrarla y qué se puede copiar de la anterior.
 */
import type { AttentionTypeDef } from "@/lib/clinical/attentionTypes";

export const SESSION_KEY = "kinesiologia.sesion";
/** Lo que se puede atender en la sala. La primera vez y las reevaluaciones usan la ficha completa. */
export const SALA_TYPES = [
  { key: SESSION_KEY, label: "Sesión" },
  { key: "kinesiologia.evaluacion", label: "Primera evaluación" },
  { key: "kinesiologia.reevaluacion", label: "Reevaluación" },
] as const;
export const isSalaType = (key: string | null | undefined): key is string => SALA_TYPES.some((t) => t.key === key);

export const F = {
  painStart: "pain.eva",
  painEnd: "kine.painEnd",
  techniques: "kine.techniques",
  exercises: "kine.exercises",
  tolerance: "kine.tolerance",
  next: "kine.nextLoad",
  note: "note.free",
} as const;

export const TOLERANCE = ["Buena", "Regular", "Mala"];
export const NEXT_LOAD = ["Mantener", "Subir carga", "Bajar carga"];
const DEFAULT_TECHNIQUES = ["Calor / frío", "Electroterapia", "Terapia manual", "Ejercicio terapéutico", "Gimnasio", "Vendaje"];

/** Lo único que trae «Copiar sesión anterior»: nunca dolor, tolerancia ni nota, para no registrar algo que no pasó hoy. */
export const COPYABLE = [F.techniques, F.exercises] as const;

export function techniquesOf(type: Pick<AttentionTypeDef, "blocks"> | null | undefined): string[] {
  const field = type?.blocks.flatMap((b) => b.fields).find((f) => f.id === F.techniques);
  return field?.options?.length ? field.options : DEFAULT_TECHNIQUES;
}

/** Estructura de la sesión corta, con las técnicas que la clínica haya configurado. */
export function shortSession(type: AttentionTypeDef): AttentionTypeDef {
  if (type.key !== SESSION_KEY) return type;
  return {
    ...type,
    noteFormat: "free",
    blocks: [
      {
        id: "sala",
        title: "Sesión de hoy",
        fields: [
          { id: F.painStart, label: "Dolor al empezar", kind: "scale", min: 0, max: 10, carry: true },
          { id: F.techniques, label: "Técnicas", kind: "checklist", options: techniquesOf(type), width: "full" },
          { id: F.exercises, label: "Ejercicios", kind: "longtext", width: "full" },
          { id: F.tolerance, label: "Tolerancia", kind: "list", options: TOLERANCE },
          { id: F.painEnd, label: "Dolor al terminar", kind: "scale", min: 0, max: 10, carry: true },
          { id: F.next, label: "Próxima sesión", kind: "list", options: NEXT_LOAD },
        ],
      },
    ],
  };
}

export type Values = Record<string, string>;

const pain = (v: string | undefined) => (v !== undefined && /^(10|\d)$/.test(v.trim()) ? Number(v) : null);

/** La nota es obligatoria si algo no anduvo bien: mala tolerancia o más dolor que al empezar. */
export function noteRequired(v: Values) {
  const a = pain(v[F.painStart]);
  const b = pain(v[F.painEnd]);
  return v[F.tolerance] === "Mala" || (a !== null && b !== null && b > a);
}

/** Qué falta para cerrar la sesión corta (vacío = se puede cerrar). */
export function missingToClose(v: Values): string[] {
  const out: string[] = [];
  if (pain(v[F.painStart]) === null) out.push("dolor al empezar");
  let techniques: unknown = [];
  try {
    techniques = JSON.parse(v[F.techniques] || "[]");
  } catch {
    /* sin técnicas válidas */
  }
  if (!(Array.isArray(techniques) && techniques.length) && !v[F.exercises]?.trim()) out.push("técnicas o ejercicios");
  if (!TOLERANCE.includes(v[F.tolerance] ?? "")) out.push("tolerancia");
  if (pain(v[F.painEnd]) === null) out.push("dolor al terminar");
  if (!NEXT_LOAD.includes(v[F.next] ?? "")) out.push("próxima sesión");
  if (noteRequired(v) && !v[F.note]?.trim()) out.push("nota (hubo mala tolerancia o subió el dolor)");
  return out;
}

export function copyPrevious(previous: Values): Values {
  return Object.fromEntries(COPYABLE.filter((k) => previous[k]).map((k) => [k, previous[k]]));
}

export type Exercise = { name: string; sets: string; reps: string; load: string };

/** Los ejercicios se guardan como texto legible («Sentadilla · 3x12 · 10 kg»), igual en cualquier pantalla de la ficha. */
export function writeExercises(rows: Exercise[]): string {
  return rows
    .filter((r) => r.name.trim())
    .map((r) => {
      const dose = r.sets.trim() && r.reps.trim() ? `${r.sets.trim()}x${r.reps.trim()}` : r.sets.trim() ? `${r.sets.trim()} series` : r.reps.trim() ? `${r.reps.trim()} repeticiones` : "";
      return [r.name.trim().replace(/\s*[\n·]\s*/g, " "), dose, r.load.trim() ? `${r.load.trim()} kg` : ""].filter(Boolean).join(" · ");
    })
    .join("\n");
}

export function readExercises(text: string | undefined): Exercise[] {
  return (text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const row: Exercise = { name: "", sets: "", reps: "", load: "" };
      const names: string[] = [];
      for (const part of line.split("·").map((p) => p.trim())) {
        const dose = part.match(/^(\d{1,3})\s*x\s*(\d{1,3})$/i);
        const sets = part.match(/^(\d{1,3}) series$/);
        const reps = part.match(/^(\d{1,3}) repeticiones$/);
        const load = part.match(/^([\d.,]{1,6}) kg$/i);
        if (dose) [row.sets, row.reps] = [dose[1], dose[2]];
        else if (sets) row.sets = sets[1];
        else if (reps) row.reps = reps[1];
        else if (load) row.load = load[1];
        else if (part) names.push(part);
      }
      row.name = names.join(" ");
      return row;
    });
}

import {
  Activity,
  ClipboardCheck,
  ClipboardList,
  FileText,
  LayoutGrid,
  NotebookPen,
  Ruler,
  Sparkles,
  Stethoscope,
  Target,
  UserRoundCheck,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type {
  ConsultationSectionKey,
  ConsultationVitalKey,
} from "@/domain/consultations/entities/Consultation";
import { NOTE_FORMATS, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";

/** Paleta corporativa. Se centraliza aca para no repetir el hex por toda la UI. */
export const BRAND = {
  base: "rgb(var(--rd-accent))",
  deep: "rgb(var(--rd-accent-strong))",
  hover: "rgb(var(--rd-accent))",
  mist: "rgb(var(--rd-accent-mist))",
} as const;

export type ConsultationStageKey =
  | "intake"
  | "vitals"
  | "assessment"
  | "records"
  | "diagnosis"
  | "module"
  | "note"
  | "closure"
  /** Paso de un flujo guiado (por ejemplo "step:measures"). */
  | `step:${string}`;

export const stepIdOf = (key: ConsultationStageKey) => (key.startsWith("step:") ? key.slice(5) : null);

const STEP_ICONS: Record<string, LucideIcon> = {
  goals: Target,
  adherence: Target,
  measures: Ruler,
  anamnesis: Utensils,
  ai: Sparkles,
  plan: ClipboardList,
  prescription: ClipboardList,
};

export type ConsultationStageMeta = {
  key: ConsultationStageKey;
  label: string;
  /** Frase corta bajo el titulo de la etapa. */
  caption: string;
  icon: LucideIcon;
  /** Secciones narrativas que esta etapa edita. */
  sections: ConsultationSectionKey[];
  /**
   * Seccion que marca la etapa como cubierta. Null = la etapa no exige texto
   * (vitales y fichas son opcionales segun el tipo de atencion).
   */
  keySection: ConsultationSectionKey | null;
};

/**
 * Las etapas siguen el orden real de una atencion. El profesional puede saltar
 * entre ellas libremente: el orden guia, no obliga.
 */
export const CONSULTATION_STAGES: ConsultationStageMeta[] = [
  {
    key: "intake",
    label: "Recepción",
    caption: "Identifica al paciente y registra por qué viene.",
    icon: UserRoundCheck,
    sections: ["allergies", "currentMedication", "chiefComplaint"],
    keySection: "chiefComplaint",
  },
  {
    key: "vitals",
    label: "Signos vitales",
    caption: "Mediciones de hoy y su variación respecto de la última consulta.",
    icon: Activity,
    sections: [],
    keySection: null,
  },
  {
    key: "assessment",
    label: "Evaluación",
    caption: "Anamnesis y examen físico.",
    icon: Stethoscope,
    sections: ["anamnesis", "physicalExam"],
    keySection: "anamnesis",
  },
  {
    key: "records",
    label: "Ficha clínica",
    caption: "Formularios por plantilla asociados a esta cita.",
    icon: FileText,
    sections: [],
    keySection: null,
  },
  {
    key: "diagnosis",
    label: "Diagnóstico",
    caption: "Impresión diagnóstica, receta e indicaciones.",
    icon: ClipboardList,
    sections: [
      "diagnosis",
      "diagnosisCode",
      "differential",
      "procedures",
      "prescription",
      "indications",
    ],
    keySection: "diagnosis",
  },
  {
    key: "closure",
    label: "Resumen y firma",
    caption: "Revisa el documento, deja lo que sigue y firma.",
    icon: ClipboardCheck,
    sections: ["privateNote", "carePlan", "referral"],
    keySection: null,
  },
];

export const CONSULTATION_STAGE_KEYS = CONSULTATION_STAGES.map((stage) => stage.key);

const stageMeta = (key: ConsultationStageKey) => CONSULTATION_STAGES.find((stage) => stage.key === key)!;

/**
 * Etapas segun el tipo de atencion. Medicina usa las clasicas (y suma la de examenes si el tipo trae
 * bloques); las demas especialidades van: recepcion, modulo de la especialidad, nota y cierre.
 */
export function stagesFor(type: AttentionTypeDef | null): ConsultationStageMeta[] {
  const moduleStage: ConsultationStageMeta = {
    key: "module",
    label: type?.name ?? "Atención",
    caption: type?.description || "Los datos de este tipo de atención.",
    icon: LayoutGrid,
    sections: [],
    keySection: null,
  };
  const note: ConsultationStageMeta = {
    key: "note",
    label: type ? `Nota ${NOTE_FORMATS[type.noteFormat].label}` : "Nota",
    caption: "La evolución de la sesión en el formato de tu especialidad.",
    icon: NotebookPen,
    sections: [],
    keySection: null,
  };
  // Flujo guiado (nutricion): un paso por etapa y despues "Resumen y firma". Sin nota de evolucion.
  if (type?.steps?.length) {
    const steps: ConsultationStageMeta[] = type.steps.map((step) => ({
      key: `step:${step.id}` as ConsultationStageKey,
      label: step.label,
      caption: step.caption,
      icon: STEP_ICONS[step.id] ?? LayoutGrid,
      sections: step.withIntake ? ["chiefComplaint"] : [],
      keySection: null,
    }));
    return [...steps, stageMeta("closure")];
  }
  if (!type || type.classicStages) {
    // Medicina en 4 pasos: los signos vitales y los formularios viven dentro de la evaluacion.
    const assessment = { ...stageMeta("assessment"), caption: "Signos vitales, anamnesis y examen físico." };
    const diagnosis = { ...stageMeta("diagnosis"), label: "Diagnóstico y receta" };
    return [stageMeta("intake"), assessment, ...(type?.blocks.length ? [moduleStage] : []), diagnosis, stageMeta("closure")];
  }
  // Recepcion y evaluacion van juntas: motivo, antecedentes y los bloques de la especialidad en una pagina.
  const intake = { ...stageMeta("intake"), label: "Antecedentes", caption: "Motivo de consulta y lo que trae el paciente." };
  const hasEvaluation = type.blocks.some((block) => !block.placement);
  const evaluation = { ...moduleStage, label: type.name, caption: "La evaluación de hoy." };
  return [intake, ...(hasEvaluation ? [evaluation] : []), note, stageMeta("closure")];
}

/** Signos vitales en el orden en que se toman en box. */
export const VITALS_LAYOUT: Array<{ title: string; keys: ConsultationVitalKey[] }> = [
  { title: "Hemodinamia", keys: ["systolicBp", "diastolicBp", "heartRate"] },
  { title: "Respiratorio", keys: ["respiratoryRate", "oxygenSaturation", "temperature"] },
  { title: "Antropometría", keys: ["weight", "height"] },
  { title: "Otros", keys: ["painScale", "glucose"] },
];

/** Atajos de "vuelve en...". El ultimo elemento habilita la fecha manual. */
export const FOLLOW_UP_PRESETS: Array<{ label: string; days: number }> = [
  { label: "3 días", days: 3 },
  { label: "1 semana", days: 7 },
  { label: "2 semanas", days: 14 },
  { label: "1 mes", days: 30 },
  { label: "3 meses", days: 90 },
  { label: "6 meses", days: 180 },
];

/** Frecuencias tipicas de un plan de sesiones. */
export const PLAN_FREQUENCY_PRESETS: Array<{ label: string; days: number }> = [
  { label: "Diario", days: 1 },
  { label: "2 veces/semana", days: 3 },
  { label: "Semanal", days: 7 },
  { label: "Quincenal", days: 15 },
  { label: "Mensual", days: 30 },
];

export const AUTOSAVE_DELAY_MS = 1400;
export const PRIVATE_NOTE_MAX = 1000;

/**
 * Tipos de atencion por especialidad: que tarjetas ve el profesional al abrir una cita y que bloques
 * trae la ficha de cada una. Los de fabrica viven aca (clave "<especialidad>.<tipo>"); los que crea cada
 * profesional viven en la tabla AttentionType (clave "custom:<id>") con la misma forma.
 *
 * Al iniciar una consulta se copia la definicion completa a ClinicalVisit.attentionSnapshot, asi una
 * sesion antigua se sigue leyendo con la estructura con la que se registro aunque el tipo cambie despues.
 *
 * Los ids de campo son globales ("nutri.weight"): un control encuentra el valor de la primera consulta
 * por el mismo id y lo muestra al lado ("antes 93,6 kg").
 */

import { NUTRITION_TYPES } from "./nutritionTypes";

/**
 * chips: lista libre de etiquetas (con sugerencias en `options`), se guarda como JSON.
 * mealtimes: tiempos de comida marcados con su horario, JSON { desayuno: "08:00", ... }.
 * portions: tabla de porciones por tiempo de comida y grupo de alimentos, JSON.
 * facemap: puntos marcados sobre un rostro de frente con producto y cantidad (F-009), JSON de `faceMap.ts`.
 */
export type AttentionFieldKind = "text" | "longtext" | "number" | "checkbox" | "list" | "scale" | "checklist" | "date" | "chips" | "mealtimes" | "portions" | "facemap" | "odontogram";

export type AttentionField = {
  id: string;
  label: string;
  kind: AttentionFieldKind;
  unit?: string;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  help?: string;
  /** Muestra el valor de la ultima atencion al lado del campo. */
  carry?: boolean;
  /** Ancho en la grilla: "full" ocupa toda la fila. */
  width?: "half" | "full";
  /** Solo se muestra si otro campo tiene (o incluye, si es lista) este valor, o alguno de ellos. */
  showIf?: { id: string; value: string | string[] };
  /** No siempre se pregunta: queda detrás de «Más preguntas». */
  more?: boolean;
  /** Se mide o se pregunta cada vez: muestra lo anterior, pero «Traer lo de la última vez» no lo copia. */
  fresh?: boolean;
};

export type AttentionBlock = {
  id: string;
  title: string;
  description?: string;
  fields: AttentionField[];
  /**
   * Donde se llena el bloque. Sin valor: en la evaluacion de hoy (paso 2). "intake": junto a los
   * antecedentes (paso 1, lo que trae el paciente). "closure": en "Resumen y firma" (por ejemplo la minuta).
   */
  placement?: "intake" | "closure";
  /** En tipos con pasos guiados (`steps`), el paso donde va el bloque. */
  step?: string;
  /** Texto de ejemplo para partir (por ejemplo una minuta tipo), por id de campo. */
  example?: { label: string; values: Record<string, string> };
};

/** "none": flujo guiado sin nota de evolucion (por ejemplo nutricion). */
export type NoteFormat = "soap" | "dap" | "birp" | "free" | "none";
export type AttentionKind = "first" | "followup" | "closure" | "procedure" | "other";

export type SpecialtyKey =
  | "medicina"
  | "kinesiologia"
  | "nutricion"
  | "psicologia"
  | "matroneria"
  | "terapia-ocupacional"
  | "dermo"
  | "odontologia"
  | "fonoaudiologia"
  | "enfermeria"
  | "trabajo-social";

export type AttentionTypeDef = {
  key: string;
  specialty: SpecialtyKey;
  name: string;
  description: string;
  kind: AttentionKind;
  noteFormat: NoteFormat;
  durationMinutes: number;
  color: string;
  /** Medicina usa las etapas clasicas (signos vitales, evaluacion, diagnostico, receta). */
  classicStages?: boolean;
  /** Pide los signos vitales aunque no lleve diagnóstico ni receta (enfermería). */
  vitals?: boolean;
  /**
   * Flujo guiado: cada paso es una etapa con sus bloques (bloque.step). El primero con `withIntake`
   * muestra ademas el motivo y los antecedentes generales. Despues de los pasos viene "Resumen y firma".
   */
  steps?: Array<{ id: string; label: string; caption: string; withIntake?: boolean }>;
  blocks: AttentionBlock[];
  custom?: boolean;
  shared?: boolean;
  ownerUserId?: string;
  version?: number;
};

export const SPECIALTY_LABEL: Record<SpecialtyKey, string> = {
  medicina: "Medicina",
  kinesiologia: "Kinesiología",
  nutricion: "Nutrición",
  psicologia: "Psicología",
  matroneria: "Matronería y ginecología",
  "terapia-ocupacional": "Terapia ocupacional",
  dermo: "Dermatología, podología y estética",
  odontologia: "Odontología",
  fonoaudiologia: "Fonoaudiología",
  enfermeria: "Enfermería",
  "trabajo-social": "Trabajo social",
};

/**
 * XC13: odontología y fonoaudiología usaban la ficha de medicina y de terapia ocupacional; enfermería y trabajo
 * social, las de medicina y psicología. Los tipos propios que
 * esos profesionales crearon antes quedaron guardados con la especialidad anterior y se siguen mostrando.
 */
export const LEGACY_SPECIALTY: Partial<Record<SpecialtyKey, SpecialtyKey>> = {
  odontologia: "medicina",
  fonoaudiologia: "terapia-ocupacional",
  enfermeria: "medicina",
  "trabajo-social": "psicologia",
};

/** Profesion del catalogo (slug) -> especialidad de la ficha. */
const SLUG_TO_SPECIALTY: Record<string, SpecialtyKey> = {
  medico: "medicina",
  psiquiatra: "medicina",
  enfermero: "enfermeria",
  odontologo: "odontologia",
  dentista: "odontologia",
  kinesiologo: "kinesiologia",
  nutricionista: "nutricion",
  psicologo: "psicologia",
  psicopedagogo: "psicologia",
  "trabajador-social": "trabajo-social",
  matron: "matroneria",
  matrona: "matroneria",
  "terapeuta-ocupacional": "terapia-ocupacional",
  fonoaudiologo: "fonoaudiologia",
  podologo: "dermo",
};

const isPhysician = (professionSlug?: string | null) => professionSlug === "medico" || professionSlug === "psiquiatra";

/** Especialidad a partir de la profesion y, de respaldo, del texto libre de especialidad. */
export function specialtyFor(professionSlug?: string | null, specialtyText?: string | null): SpecialtyKey {
  // Sin tildes: «estética» y «fonoaudióloga» también tienen que reconocerse.
  const t = (specialtyText ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  // «Médico» no dice qué ve: piel y ginecología tienen su propia ficha.
  if (professionSlug === "medico") return /derma|estetic|cosmet/.test(t) ? "dermo" : /gine|obstet/.test(t) ? "matroneria" : "medicina";
  if (professionSlug && SLUG_TO_SPECIALTY[professionSlug]) return SLUG_TO_SPECIALTY[professionSlug];
  if (/odonto|dental|dentist|ortodonc|endodonc|periodonc/.test(t)) return "odontologia";
  if (/fono/.test(t)) return "fonoaudiologia";
  if (/derma|estetic|podolog|cosmet/.test(t)) return "dermo";
  if (/kine|fisio/.test(t)) return "kinesiologia";
  if (/nutri/.test(t)) return "nutricion";
  if (/psico/.test(t)) return "psicologia";
  if (/matron|obstet|gine/.test(t)) return "matroneria";
  if (/ocupacional/.test(t)) return "terapia-ocupacional";
  if (/enfermer/.test(t)) return "enfermeria";
  if (/trabaj\w* social|asistente social/.test(t)) return "trabajo-social";
  return "medicina";
}

/** Las fichas que ve cada profesional: las suyas y, si es médico o médica con otra especialidad, también las de medicina. */
export function specialtiesFor(professionSlug?: string | null, specialtyText?: string | null): SpecialtyKey[] {
  const own = specialtyFor(professionSlug, specialtyText);
  return isPhysician(professionSlug) && own !== "medicina" ? [own, "medicina"] : [own];
}

/** Quien es médico o médica escribe historia, examen y diagnóstico también en las fichas de su especialidad. */
export function typeFor(type: AttentionTypeDef, professionSlug?: string | null): AttentionTypeDef {
  return isPhysician(professionSlug) && !type.custom && (type.specialty === "dermo" || type.specialty === "matroneria") ? { ...type, classicStages: true } : type;
}

// ---------------------------------------------------------------- campos reutilizados

/** Odontograma FDI compartido por las tarjetas de odontología: mismo id para traer el estado de la última vez. */
const odontogramField: AttentionField = {
  id: "odo.chart",
  label: "Odontograma",
  kind: "odontogram",
  carry: true,
  width: "full",
  help: "Elige caries, restauración, ausente u otro estado y toca la cara o la pieza. Rojo = por tratar; azul = lo que ya existe.",
};

const eva: AttentionField = { id: "pain.eva", label: "Dolor", kind: "scale", min: 0, max: 10, carry: true, fresh: true, help: "0 sin dolor, 10 el peor dolor imaginable." };
const painZone: AttentionField = { id: "pain.zone", label: "Zona del dolor", kind: "text", placeholder: "Ej: rodilla derecha, cara medial", carry: true };
const rom: AttentionField = { id: "kine.rom", label: "Rango de movimiento", kind: "longtext", placeholder: "Ej: flexión rodilla D 110° (normal 135°)", carry: true, width: "full" };
const strength: AttentionField = { id: "kine.strength", label: "Fuerza muscular (0-5)", kind: "scale", min: 0, max: 5, carry: true, fresh: true };

const weight: AttentionField = { id: "body.weight", label: "Peso", kind: "number", unit: "kg", min: 2, max: 400, step: 0.1, carry: true, fresh: true };
const height: AttentionField = { id: "body.height", label: "Talla", kind: "number", unit: "cm", min: 40, max: 230, step: 0.5, carry: true };

/** Minuta simple (provisoria hasta la minuta semanal con IA). Parte cerrada: a veces basta con las porciones. */
const NUTRITION_MENU: AttentionBlock = {
  id: "menu",
  title: "Minuta",
  description: "Qué comer en cada comida. Se la lleva en el documento.",
  placement: "closure",
  fields: [
    { id: "nutri.menu.breakfast", label: "Desayuno", kind: "longtext", carry: true, width: "half", more: true },
    { id: "nutri.menu.snack1", label: "Colación de media mañana", kind: "longtext", carry: true, width: "half", more: true },
    { id: "nutri.menu.lunch", label: "Almuerzo", kind: "longtext", carry: true, width: "half", more: true },
    { id: "nutri.menu.tea", label: "Once", kind: "longtext", carry: true, width: "half", more: true },
    { id: "nutri.menu.dinner", label: "Cena", kind: "longtext", carry: true, width: "half", more: true },
    { id: "nutri.menu.notes", label: "Recomendaciones", kind: "longtext", carry: true, more: true },
  ],
  example: {
    label: "Usar minuta de ejemplo (1.800 kcal)",
    values: {
      "nutri.menu.breakfast": "1 taza de leche descremada o yogur sin azúcar\n1/2 marraqueta integral con 2 cucharadas de palta o 1 huevo\n1 fruta",
      "nutri.menu.snack1": "1 fruta o 1 yogur proteico",
      "nutri.menu.lunch": "Ensalada a libre demanda (lechuga, tomate, pepino) con 1 cucharadita de aceite\n1 presa de pollo, pavo o pescado (del tamaño de la palma)\n3/4 taza de arroz, fideos o legumbres\n1 fruta de postre",
      "nutri.menu.tea": "Té o café sin azúcar\n1/2 pan integral con quesillo o pavo",
      "nutri.menu.dinner": "Igual que el almuerzo, con media porción de arroz o fideos\nO una tortilla de verduras con ensalada",
      "nutri.menu.notes": "Agua: 8 vasos al día. Evitar bebidas y jugos azucarados. Comer cada 3 a 4 horas, sin saltarse comidas.",
    },
  },
};

/** Riesgo de hacerse daño o de dañar a alguien. Se pregunta cada vez: lo anterior se muestra, nunca se copia solo. */
const RISK: AttentionField[] = [
  { id: "psi.risk", label: "Riesgo hoy", kind: "list", options: ["Sin riesgo", "Bajo", "Moderado", "Alto"], carry: true, fresh: true, width: "full", help: "De hacerse daño o de dañar a otra persona." },
  {
    id: "psi.safety",
    label: "Qué se acordó para cuidarla",
    kind: "longtext",
    placeholder: "Ej: hoy la acompaña su hermana, los medicamentos quedan guardados en otra casa y hablamos el jueves",
    carry: true,
    fresh: true,
    width: "full",
    showIf: { id: "psi.risk", value: ["Moderado", "Alto"] },
  },
];

// ---------------------------------------------------------------------- catalogo

const SPECIALTY_ATTENTION_TYPES: AttentionTypeDef[] = [
  // Medicina general
  {
    key: "medicina.primera",
    specialty: "medicina",
    name: "Primera vez",
    description: "Historia, examen, diagnóstico e indicaciones.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 30,
    color: "#50c9d5",
    classicStages: true,
    blocks: [],
  },
  {
    key: "medicina.control",
    specialty: "medicina",
    name: "Control",
    description: "Evolución desde la última consulta y ajuste del tratamiento.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 20,
    color: "#6250d6",
    classicStages: true,
    blocks: [],
  },
  {
    key: "medicina.examenes",
    specialty: "medicina",
    name: "Revisión de exámenes",
    description: "Lectura de resultados y decisión clínica.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 15,
    color: "#eda100",
    classicStages: true,
    blocks: [
      {
        id: "exams",
        title: "Exámenes revisados",
        fields: [
          { id: "exams.list", label: "Exámenes y resultados", kind: "longtext", placeholder: "Hemograma: Hb 13,2 ...", width: "full" },
          { id: "exams.status", label: "Resultado general", kind: "list", options: ["Normal", "Alterado, sin cambios de tratamiento", "Alterado, requiere ajuste", "Requiere derivación"] },
        ],
      },
    ],
  },

  // Kinesiologia
  {
    key: "kinesiologia.evaluacion",
    specialty: "kinesiologia",
    name: "Evaluación inicial",
    description: "Dolor, rango de movimiento, fuerza y objetivos del tratamiento.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#50c9d5",
    blocks: [
      { id: "pain", title: "Dolor", fields: [eva, painZone] },
      { id: "eval", title: "Evaluación", fields: [rom, strength, { id: "kine.tests", label: "Pruebas especiales", kind: "longtext", width: "full" }] },
      {
        id: "goals",
        title: "Objetivos",
        fields: [
          { id: "kine.goals", label: "Objetivos del tratamiento", kind: "checklist", options: ["Disminuir el dolor", "Recuperar rango de movimiento", "Fortalecer", "Mejorar la marcha", "Volver al deporte", "Volver al trabajo"], width: "full" },
          { id: "kine.sessions", label: "Sesiones estimadas", kind: "number", min: 1, max: 60 },
        ],
      },
    ],
  },
  {
    key: "kinesiologia.sesion",
    specialty: "kinesiologia",
    name: "Sesión / gimnasio",
    description: "Lo que se hizo hoy y cómo lo toleró.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 40,
    color: "#6250d6",
    blocks: [
      { id: "pain", title: "Dolor", fields: [eva, painZone] },
      {
        id: "session",
        title: "Sesión de hoy",
        fields: [
          { id: "kine.techniques", label: "Técnicas", kind: "checklist", options: ["Calor / frío", "Electroterapia", "Terapia manual", "Ejercicio terapéutico", "Gimnasio", "Vendaje"], width: "full" },
          { id: "kine.exercises", label: "Ejercicios realizados", kind: "longtext", placeholder: "Sentadilla 3x12, puente glúteo 3x15 ...", width: "full" },
          { id: "kine.tolerance", label: "Tolerancia", kind: "list", options: ["Buena", "Regular", "Mala"] },
        ],
      },
    ],
  },
  {
    key: "kinesiologia.reevaluacion",
    specialty: "kinesiologia",
    name: "Reevaluación",
    description: "Compara con la evaluación inicial y ajusta el plan.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#eda100",
    blocks: [
      { id: "pain", title: "Dolor", fields: [eva, painZone] },
      { id: "eval", title: "Evaluación", fields: [rom, strength] },
      { id: "progress", title: "Avance", fields: [{ id: "kine.progress", label: "Logro de objetivos", kind: "scale", min: 0, max: 10, carry: true, fresh: true }, { id: "kine.plan", label: "Ajuste del plan", kind: "longtext", width: "full" }] },
    ],
  },

  // Nutricion: flujo guiado sin SOAP (ver nutritionTypes.ts). La minuta simple va en el cierre
  // hasta que este la minuta semanal con IA.
  ...NUTRITION_TYPES.map((type) => ({ ...type, blocks: [...type.blocks, NUTRITION_MENU] })),

  // Psicologia
  {
    key: "psicologia.entrevista",
    specialty: "psicologia",
    name: "Primera entrevista",
    description: "Motivo de consulta, historia y evaluación de riesgo.",
    kind: "first",
    noteFormat: "free",
    durationMinutes: 60,
    color: "#50c9d5",
    blocks: [
      {
        id: "context",
        title: "Motivo y contexto",
        fields: [
          { id: "psi.history", label: "Historia del problema", kind: "longtext", width: "full" },
          { id: "psi.support", label: "Red de apoyo", kind: "longtext", width: "full" },
        ],
      },
      { id: "risk", title: "Riesgo", fields: RISK },
    ],
  },
  {
    key: "psicologia.seguimiento",
    specialty: "psicologia",
    name: "Seguimiento",
    description: "Ánimo de la semana, riesgo y lo trabajado en la sesión.",
    kind: "followup",
    noteFormat: "dap",
    durationMinutes: 50,
    color: "#6250d6",
    blocks: [{ id: "mood", title: "Cómo está hoy", fields: [{ id: "psi.mood", label: "Ánimo", kind: "scale", min: 0, max: 10, carry: true, fresh: true, help: "0 muy bajo, 10 muy bueno." }, ...RISK] }],
  },
  {
    key: "psicologia.cierre",
    specialty: "psicologia",
    name: "Cierre / alta",
    description: "Logros del proceso y recomendaciones.",
    kind: "closure",
    noteFormat: "free",
    durationMinutes: 50,
    color: "#16a34a",
    blocks: [
      {
        id: "closing",
        title: "Cierre del proceso",
        fields: [
          { id: "psi.closeReason", label: "Motivo del cierre", kind: "list", options: ["Alta terapéutica", "Derivación", "Acuerdo mutuo", "Abandono"] },
          { id: "psi.achievements", label: "Logros", kind: "longtext", width: "full" },
          { id: "psi.recommendations", label: "Recomendaciones", kind: "longtext", width: "full" },
        ],
      },
    ],
  },

  // Matroneria
  {
    key: "matroneria.ingreso",
    specialty: "matroneria",
    name: "Ingreso prenatal",
    description: "Edad gestacional, antecedentes y exámenes de ingreso.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#50c9d5",
    blocks: [
      {
        id: "pregnancy",
        title: "Gestación",
        fields: [
          { id: "mat.lmp", label: "Fecha de última regla", kind: "date", carry: true },
          { id: "mat.usWeeks", label: "Semanas por ecografía", kind: "number", unit: "sem", min: 0, max: 44, step: 0.1 },
          { id: "mat.gpa", label: "Gestas / partos / abortos", kind: "text", placeholder: "G2 P1 A0", carry: true },
        ],
      },
      { id: "body", title: "Mediciones", fields: [weight, height, { id: "mat.bp", label: "Presión arterial", kind: "text", placeholder: "110/70", carry: true, fresh: true }] },
      { id: "history", title: "Antecedentes", fields: [{ id: "mat.obHistory", label: "Antecedentes obstétricos", kind: "longtext", width: "full" }] },
    ],
  },
  {
    key: "matroneria.control",
    specialty: "matroneria",
    name: "Control prenatal",
    description: "Peso, altura uterina, latidos y movimientos fetales.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 30,
    color: "#6250d6",
    blocks: [
      { id: "pregnancy", title: "Gestación", fields: [{ id: "mat.lmp", label: "Fecha de última regla", kind: "date", carry: true }] },
      { id: "body", title: "Mediciones", fields: [weight, { id: "mat.bp", label: "Presión arterial", kind: "text", placeholder: "110/70", carry: true, fresh: true }, { id: "mat.fundal", label: "Altura uterina", kind: "number", unit: "cm", min: 5, max: 45, carry: true, fresh: true }, { id: "mat.fhr", label: "Latidos fetales", kind: "number", unit: "lpm", min: 60, max: 220, carry: true }] },
      { id: "fetal", title: "Bienestar", fields: [{ id: "mat.movements", label: "Movimientos fetales", kind: "list", options: ["Presentes", "Disminuidos", "Ausentes"] }, { id: "mat.edema", label: "Edema", kind: "list", options: ["Sin edema", "Leve", "Moderado", "Severo"] }] },
    ],
  },
  {
    key: "matroneria.posparto",
    specialty: "matroneria",
    name: "Posparto",
    description: "Lactancia, involución y estado emocional.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 30,
    color: "#16a34a",
    blocks: [
      {
        id: "postpartum",
        title: "Puerperio",
        fields: [
          { id: "mat.breastfeeding", label: "Lactancia", kind: "list", options: ["Exclusiva", "Mixta", "Fórmula"] },
          { id: "mat.uterus", label: "Involución uterina", kind: "list", options: ["Adecuada", "Subinvolución"] },
          { id: "mat.epds", label: "Escala de Edimburgo (EPDS)", kind: "number", min: 0, max: 30, help: "10 o más sugiere evaluar depresión posparto." },
          { id: "mat.wound", label: "Herida o episiotomía", kind: "text" },
        ],
      },
    ],
  },
  {
    key: "matroneria.ginecologico",
    specialty: "matroneria",
    name: "Control ginecológico",
    description: "Ciclo, anticoncepción y exámenes preventivos.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 30,
    color: "#e11d48",
    blocks: [
      {
        id: "cycle",
        title: "Ciclo y anticoncepción",
        fields: [
          { id: "mat.lmp", label: "Fecha de última regla", kind: "date", carry: true, fresh: true },
          { id: "mat.cycle", label: "Cómo es su ciclo", kind: "list", options: ["Regular", "Irregular", "Sin regla"], carry: true },
          { id: "mat.contraception", label: "Método anticonceptivo", kind: "list", options: ["Ninguno", "Pastillas", "Inyección", "Implante", "T de cobre", "DIU hormonal", "Preservativo", "Ligadura o vasectomía"], carry: true, width: "full" },
        ],
      },
      {
        id: "prevention",
        title: "Exámenes preventivos",
        fields: [
          { id: "mat.lastPap", label: "Último PAP", kind: "date", carry: true },
          { id: "mat.lastPapResult", label: "Resultado del PAP", kind: "list", options: ["Normal", "Alterado", "No lo sabe"], carry: true },
          { id: "mat.lastMammogram", label: "Última mamografía", kind: "date", carry: true, more: true },
        ],
      },
      {
        id: "gyn-exam",
        title: "Examen",
        fields: [
          { id: "mat.breast", label: "Mamas", kind: "longtext", width: "half", more: true },
          { id: "mat.pelvic", label: "Examen ginecológico", kind: "longtext", width: "half", more: true },
        ],
      },
    ],
  },

  // Terapia ocupacional
  {
    key: "terapia-ocupacional.evaluacion",
    specialty: "terapia-ocupacional",
    name: "Evaluación inicial",
    description: "Cómo se desenvuelve en el día a día y sus metas.",
    kind: "first",
    noteFormat: "birp",
    durationMinutes: 60,
    color: "#50c9d5",
    blocks: [
      {
        id: "performance",
        title: "Cómo se desenvuelve",
        fields: [
          { id: "to.routine", label: "Rutina diaria", kind: "longtext", width: "full" },
          { id: "to.areas", label: "Áreas afectadas", kind: "checklist", options: ["AVD básicas", "AVD instrumentales", "Trabajo o estudio", "Ocio", "Participación social", "Descanso y sueño"], width: "full" },
        ],
      },
      { id: "goals", title: "Metas funcionales", fields: [{ id: "to.goals", label: "Metas (una por línea)", kind: "longtext", width: "full", carry: true }] },
    ],
  },
  {
    key: "terapia-ocupacional.intervencion",
    specialty: "terapia-ocupacional",
    name: "Intervención",
    description: "Metas trabajadas, cómo respondió y tareas para la casa.",
    kind: "followup",
    noteFormat: "birp",
    durationMinutes: 45,
    color: "#6250d6",
    blocks: [{ id: "session", title: "Sesión", fields: [{ id: "to.goals", label: "Metas trabajadas", kind: "longtext", width: "full", carry: true }, { id: "to.homework", label: "Tareas para la casa", kind: "longtext", width: "full" }] }],
  },
  {
    key: "terapia-ocupacional.reevaluacion",
    specialty: "terapia-ocupacional",
    name: "Reevaluación de metas",
    description: "Logro de cada meta y ajuste del plan.",
    kind: "followup",
    noteFormat: "birp",
    durationMinutes: 45,
    color: "#eda100",
    blocks: [{ id: "progress", title: "Avance", fields: [{ id: "to.progress", label: "Logro de metas", kind: "scale", min: 0, max: 10, carry: true, fresh: true }, { id: "to.goals", label: "Metas ajustadas", kind: "longtext", width: "full", carry: true }] }],
  },

  // Dermatologia, podologia y estetica
  {
    key: "dermo.evaluacion",
    specialty: "dermo",
    name: "Evaluación",
    description: "Zona, fototipo, hallazgos y fotos de inicio.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 30,
    color: "#50c9d5",
    blocks: [
      {
        id: "skin",
        title: "Evaluación",
        fields: [
          { id: "dermo.zone", label: "Zona", kind: "text", carry: true },
          { id: "dermo.phototype", label: "Fototipo", kind: "list", options: ["I", "II", "III", "IV", "V", "VI"], carry: true },
          { id: "dermo.findings", label: "Lesiones y hallazgos", kind: "longtext", width: "full" },
          { id: "dermo.photos", label: "Fotos tomadas con consentimiento", kind: "checkbox" },
        ],
      },
    ],
  },
  {
    key: "dermo.procedimiento",
    specialty: "dermo",
    name: "Procedimiento",
    description: "Producto, lote, dosis y reacciones.",
    kind: "procedure",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#6250d6",
    blocks: [
      {
        id: "procedure",
        title: "Procedimiento",
        fields: [
          { id: "dermo.procedure", label: "Procedimiento", kind: "text" },
          { id: "dermo.zone", label: "Zona tratada", kind: "text", carry: true },
          { id: "dermo.product", label: "Producto y lote", kind: "text", carry: true },
          { id: "dermo.dose", label: "Dosis o unidades", kind: "text", carry: true },
          { id: "dermo.reaction", label: "Reacciones inmediatas", kind: "longtext", width: "full" },
        ],
      },
    ],
  },
  {
    key: "dermo.control",
    specialty: "dermo",
    name: "Control con fotos",
    description: "Evolución comparada con las fotos anteriores.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 20,
    color: "#eda100",
    blocks: [
      {
        id: "followup",
        title: "Evolución",
        fields: [
          { id: "dermo.zone", label: "Zona", kind: "text", carry: true },
          { id: "dermo.satisfaction", label: "Satisfacción del paciente", kind: "scale", min: 0, max: 10, carry: true, fresh: true },
          { id: "dermo.evolution", label: "Comparación con fotos previas", kind: "longtext", width: "full" },
          { id: "dermo.photos", label: "Fotos tomadas con consentimiento", kind: "checkbox" },
        ],
      },
    ],
  },
  {
    key: "dermo.estetica",
    specialty: "dermo",
    name: "Tratamiento estético por sesiones",
    description: "Objetivo, protocolo y parámetros, sesión y cuidados.",
    kind: "procedure",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#e11d48",
    blocks: [
      {
        id: "aesthetic",
        title: "Sesión estética",
        fields: [
          { id: "dermo.goal", label: "Objetivo del tratamiento", kind: "text", carry: true, placeholder: "Ej: manchas en mejillas, flacidez abdominal" },
          { id: "dermo.zone", label: "Zona tratada", kind: "text", carry: true },
          { id: "dermo.protocol", label: "Protocolo, equipo y parámetros", kind: "longtext", carry: true, width: "full", placeholder: "Ej: radiofrecuencia 40 W, 15 min por zona" },
          { id: "dermo.session", label: "Sesión", kind: "text", carry: true, placeholder: "Ej: 3 de 6" },
          { id: "dermo.tolerance", label: "Tolerancia", kind: "scale", min: 0, max: 10, help: "0 no lo toleró, 10 sin molestias." },
          { id: "dermo.photos", label: "Fotos tomadas con consentimiento", kind: "checkbox" },
          { id: "dermo.aftercare", label: "Cuidados indicados", kind: "longtext", width: "full" },
        ],
      },
    ],
  },

  {
    key: "dermo.inyectables",
    specialty: "dermo",
    name: "Inyectables faciales",
    description: "Toxina, rellenos y bioestimuladores marcados punto a punto en el rostro.",
    kind: "procedure",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#7c3aed",
    blocks: [
      {
        id: "injectables",
        title: "Mapa facial",
        fields: [
          { id: "dermo.facemap", label: "Puntos de aplicación", kind: "facemap", carry: true, width: "full", help: "Toca el rostro para marcar cada punto. Vista de frente: la derecha del paciente queda a tu izquierda." },
          { id: "dermo.product", label: "Producto, marca y lote", kind: "text", carry: true, placeholder: "Ej: toxina 100 U, lote AB123, vence 05/2027" },
          { id: "dermo.dilution", label: "Dilución o presentación", kind: "text", carry: true, placeholder: "Ej: 2,5 ml de suero" },
          { id: "dermo.reaction", label: "Reacciones inmediatas", kind: "longtext", width: "full" },
          { id: "dermo.photos", label: "Fotos tomadas con consentimiento", kind: "checkbox" },
          { id: "dermo.aftercare", label: "Cuidados indicados", kind: "longtext", width: "full", placeholder: "Ej: no acostarse 4 horas, no masajear la zona, control en 15 días" },
        ],
      },
    ],
  },

  // Odontologia (XC13). Odontograma grafico FDI (F-103): `odo.chart` pasa de una atencion a la siguiente.
  {
    key: "odontologia.evaluacion",
    specialty: "odontologia",
    name: "Evaluación inicial",
    description: "Examen extra e intraoral, higiene, encías y piezas con hallazgos.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#50c9d5",
    blocks: [
      {
        id: "exam",
        title: "Examen",
        fields: [
          { ...eva, id: "odo.pain" },
          { id: "odo.extraoral", label: "Examen extraoral", kind: "longtext", placeholder: "ATM, ganglios, asimetrías..." },
          { id: "odo.intraoral", label: "Examen intraoral", kind: "longtext", placeholder: "Mucosas, lengua, paladar..." },
          { id: "odo.hygiene", label: "Higiene oral", kind: "list", options: ["Buena", "Regular", "Mala"], carry: true },
          { id: "odo.periodontal", label: "Estado periodontal", kind: "list", options: ["Sano", "Gingivitis", "Periodontitis leve", "Periodontitis moderada", "Periodontitis severa"], carry: true },
          { id: "odo.cariesRisk", label: "Riesgo de caries", kind: "list", options: ["Bajo", "Moderado", "Alto"], carry: true },
        ],
      },
      {
        id: "teeth",
        title: "Piezas dentales",
        description: "Numeración FDI (11 a 48; temporales 51 a 85).",
        fields: [
          { ...odontogramField },
          { id: "odo.findings", label: "Otros hallazgos por pieza", kind: "longtext", width: "full", carry: true, placeholder: "21: fractura del borde incisal\n31: movilidad grado I" },
          { id: "odo.xrays", label: "Radiografías tomadas", kind: "checklist", options: ["Retroalveolar", "Bite-wing", "Panorámica", "Oclusal"] },
          { id: "odo.plan", label: "Plan de tratamiento por etapas", kind: "longtext", width: "full", carry: true },
        ],
      },
    ],
  },
  {
    key: "odontologia.procedimiento",
    specialty: "odontologia",
    name: "Procedimiento",
    description: "Piezas tratadas, anestesia, materiales y próxima etapa.",
    kind: "procedure",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#6250d6",
    blocks: [
      {
        id: "procedure",
        title: "Procedimiento",
        fields: [
          { id: "odo.treated", label: "Piezas tratadas", kind: "chips", placeholder: "Ej: 16" },
          { id: "odo.procedure", label: "Procedimiento", kind: "text", placeholder: "Ej: obturación con resina" },
          { id: "odo.anesthesia", label: "Anestesia", kind: "list", options: ["Sin anestesia", "Tópica", "Infiltrativa", "Troncular"] },
          { id: "odo.anesthetic", label: "Anestésico y cantidad", kind: "text", placeholder: "Ej: lidocaína 2 % con epinefrina, 1 tubo" },
          { id: "odo.materials", label: "Materiales y lote", kind: "text" },
          { id: "odo.complications", label: "Complicaciones o reacciones", kind: "longtext", width: "full" },
          { id: "odo.next", label: "Próxima etapa", kind: "text", carry: true },
        ],
      },
      { id: "chart", title: "Odontograma", description: "Actualiza lo tratado hoy (por ejemplo, de caries a restauración).", fields: [{ ...odontogramField }] },
    ],
  },
  {
    key: "odontologia.control",
    specialty: "odontologia",
    name: "Control",
    description: "Dolor, cicatrización y avance del plan.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 20,
    color: "#eda100",
    blocks: [
      {
        id: "followup",
        title: "Control",
        fields: [
          { ...eva, id: "odo.pain" },
          { id: "odo.healing", label: "Cicatrización", kind: "list", options: ["Buena", "Regular", "Con complicaciones", "No aplica"] },
          { id: "odo.hygiene", label: "Higiene oral", kind: "list", options: ["Buena", "Regular", "Mala"], carry: true },
          { id: "odo.plan", label: "Avance del plan", kind: "longtext", width: "full", carry: true },
        ],
      },
      { id: "chart", title: "Odontograma", fields: [{ ...odontogramField }] },
    ],
  },

  // Enfermería: signos y cuidados, sin diagnóstico médico ni receta.
  {
    key: "enfermeria.control",
    specialty: "enfermeria",
    name: "Control",
    description: "Signos vitales, cómo sigue y cuidados.",
    kind: "followup",
    noteFormat: "free",
    durationMinutes: 20,
    color: "#50c9d5",
    vitals: true,
    blocks: [],
  },
  {
    key: "enfermeria.curacion",
    specialty: "enfermeria",
    name: "Curación",
    description: "Cómo está la herida, qué se usó y cuándo vuelve.",
    kind: "procedure",
    noteFormat: "free",
    durationMinutes: 30,
    color: "#6250d6",
    blocks: [
      {
        id: "wound",
        title: "La herida",
        fields: [
          { id: "enf.place", label: "Dónde está", kind: "text", placeholder: "Ej: talón izquierdo", carry: true },
          { id: "enf.look", label: "Cómo se ve", kind: "list", options: ["Limpia y rosada", "Con tejido amarillo", "Con tejido negro", "Cerrada"], carry: true, fresh: true },
          { id: "enf.length", label: "Largo", kind: "number", unit: "cm", min: 0, max: 60, step: 0.1, carry: true, fresh: true },
          { id: "enf.width", label: "Ancho", kind: "number", unit: "cm", min: 0, max: 60, step: 0.1, carry: true, fresh: true },
          { id: "enf.fluid", label: "Secreción", kind: "list", options: ["No tiene", "Poca", "Moderada", "Abundante"], carry: true, fresh: true },
          { id: "enf.infection", label: "Signos de infección", kind: "checklist", options: ["No tiene", "Enrojecimiento", "Calor", "Mal olor", "Pus", "Fiebre"], width: "full" },
          { ...eva, id: "enf.pain" },
        ],
      },
      {
        id: "care",
        title: "La curación de hoy",
        fields: [
          { id: "enf.cleaning", label: "Con qué se limpió", kind: "chips", options: ["Suero fisiológico", "Clorhexidina"], carry: true, width: "full" },
          { id: "enf.dressing", label: "Qué se dejó puesto", kind: "chips", options: ["Gasa", "Hidrocoloide", "Espuma", "Alginato", "Apósito con plata", "Venda"], carry: true, width: "full" },
          { id: "enf.stitches", label: "Puntos", kind: "list", options: ["No tiene", "Sigue con puntos", "Se retiraron hoy"], more: true },
        ],
      },
    ],
  },
  {
    key: "enfermeria.medicamento",
    specialty: "enfermeria",
    name: "Inyección o medicamento",
    description: "Qué se puso, cuánto, dónde y cómo lo toleró.",
    kind: "procedure",
    noteFormat: "free",
    durationMinutes: 15,
    color: "#eda100",
    blocks: [
      {
        id: "medication",
        title: "Lo que se administró",
        fields: [
          { id: "enf.medicine", label: "Medicamento o vacuna", kind: "text", placeholder: "Ej: vitamina B12", carry: true, width: "full" },
          { id: "enf.dose", label: "Cuánto", kind: "text", placeholder: "Ej: 1 ampolla de 1 mg", carry: true },
          { id: "enf.route", label: "Cómo se puso", kind: "list", options: ["En el músculo", "Bajo la piel", "En la vena", "En la piel", "Por boca"], carry: true },
          { id: "enf.site", label: "En qué parte", kind: "text", placeholder: "Ej: brazo derecho", carry: true, fresh: true },
          { id: "enf.orderedBy", label: "Quién lo indicó", kind: "text", placeholder: "Ej: receta del 12 de enero", carry: true },
          { id: "enf.lot", label: "Lote y vencimiento", kind: "text" },
          { id: "enf.reaction", label: "Cómo lo toleró", kind: "list", options: ["Sin molestias", "Molestia leve", "Tuvo una reacción"], width: "full" },
          { id: "enf.reactionText", label: "Qué reacción tuvo y qué se hizo", kind: "longtext", width: "full", showIf: { id: "enf.reaction", value: "Tuvo una reacción" } },
        ],
      },
    ],
  },

  // Trabajo social
  {
    key: "trabajo-social.entrevista",
    specialty: "trabajo-social",
    name: "Primera entrevista",
    description: "Con quién vive, quién la apoya y qué necesita resolver.",
    kind: "first",
    noteFormat: "free",
    durationMinutes: 45,
    color: "#50c9d5",
    blocks: [
      {
        id: "situation",
        title: "Su situación",
        fields: [
          { id: "soc.household", label: "Con quién vive", kind: "text", placeholder: "Ej: su mamá y dos hijos", carry: true },
          { id: "soc.support", label: "Quién la apoya", kind: "text", placeholder: "Ej: una vecina y su hermana", carry: true },
          { id: "soc.housing", label: "Vivienda", kind: "list", options: ["Propia", "Arrendada", "De un familiar", "Sin vivienda estable"], carry: true },
          { id: "soc.work", label: "Trabajo", kind: "list", options: ["Con contrato", "Por su cuenta", "Sin trabajo", "Con licencia", "Con pensión"], carry: true },
          { id: "soc.needs", label: "Qué necesita resolver", kind: "checklist", options: ["Cuidados en la casa", "Dinero o beneficios", "Vivienda", "Trabajo", "Trámites de salud", "Transporte", "Violencia"], carry: true, width: "full" },
          { id: "soc.benefits", label: "Beneficios que recibe", kind: "chips", options: ["Subsidio familiar", "Pensión Garantizada Universal", "Pensión de invalidez", "Credencial de discapacidad", "Ayuda municipal"], carry: true, width: "full" },
        ],
      },
    ],
  },
  {
    key: "trabajo-social.seguimiento",
    specialty: "trabajo-social",
    name: "Seguimiento",
    description: "Lo que se hizo y lo que falta.",
    kind: "followup",
    noteFormat: "free",
    durationMinutes: 30,
    color: "#6250d6",
    blocks: [
      {
        id: "steps",
        title: "Gestiones",
        fields: [
          { id: "soc.done", label: "Qué se hizo", kind: "longtext", width: "full", placeholder: "Ej: se envió el informe al municipio y se pidió hora en el consultorio" },
          { id: "soc.pending", label: "Qué falta y quién lo hace", kind: "longtext", width: "full", carry: true },
        ],
      },
    ],
  },

  // Fonoaudiologia (XC13)
  {
    key: "fonoaudiologia.evaluacion",
    specialty: "fonoaudiologia",
    name: "Evaluación",
    description: "Áreas evaluadas, pruebas aplicadas, diagnóstico y objetivos.",
    kind: "first",
    noteFormat: "soap",
    durationMinutes: 60,
    color: "#50c9d5",
    blocks: [
      {
        id: "areas",
        title: "Áreas evaluadas",
        fields: [
          { id: "fono.areas", label: "Áreas", kind: "checklist", options: ["Lenguaje", "Habla", "Voz", "Audición", "Deglución", "Fluidez"], carry: true },
          { id: "fono.language", label: "Lenguaje", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Lenguaje" } },
          { id: "fono.speech", label: "Habla", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Habla" } },
          { id: "fono.voice", label: "Voz", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Voz" } },
          { id: "fono.hearing", label: "Audición", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Audición" } },
          { id: "fono.swallow", label: "Deglución", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Deglución" } },
          { id: "fono.diet", label: "Consistencia segura", kind: "list", options: ["Líquidos finos", "Líquidos espesos", "Papilla", "Picado fino", "Normal"], carry: true, showIf: { id: "fono.areas", value: "Deglución" } },
          { id: "fono.fluency", label: "Fluidez", kind: "longtext", width: "full", showIf: { id: "fono.areas", value: "Fluidez" } },
        ],
      },
      {
        id: "result",
        title: "Resultado",
        fields: [
          { id: "fono.tests", label: "Pruebas aplicadas", kind: "chips", placeholder: "Ej: TEPROSIF-R, STSG, TECAL" },
          { id: "fono.diagnosis", label: "Diagnóstico fonoaudiológico", kind: "longtext", width: "full", carry: true },
          { id: "fono.goals", label: "Objetivos terapéuticos", kind: "longtext", width: "full", carry: true },
        ],
      },
    ],
  },
  {
    key: "fonoaudiologia.sesion",
    specialty: "fonoaudiologia",
    name: "Sesión",
    description: "Objetivo, actividades, desempeño y tareas para la casa.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#6250d6",
    blocks: [
      {
        id: "session",
        title: "Sesión",
        fields: [
          { id: "fono.goal", label: "Objetivo de la sesión", kind: "text", carry: true },
          { id: "fono.activities", label: "Actividades realizadas", kind: "longtext", width: "full" },
          { id: "fono.performance", label: "Desempeño", kind: "scale", min: 0, max: 10, carry: true, fresh: true },
          { id: "fono.home", label: "Tareas para la casa", kind: "longtext", width: "full" },
        ],
      },
    ],
  },
  {
    key: "fonoaudiologia.reevaluacion",
    specialty: "fonoaudiologia",
    name: "Reevaluación",
    description: "Logro de objetivos y ajuste del plan.",
    kind: "followup",
    noteFormat: "soap",
    durationMinutes: 45,
    color: "#eda100",
    blocks: [
      {
        id: "progress",
        title: "Avance",
        fields: [
          { id: "fono.progress", label: "Logro de objetivos", kind: "scale", min: 0, max: 10, carry: true, fresh: true },
          { id: "fono.diagnosis", label: "Diagnóstico fonoaudiológico", kind: "longtext", width: "full", carry: true },
          { id: "fono.goals", label: "Objetivos ajustados", kind: "longtext", width: "full", carry: true },
        ],
      },
    ],
  },
];

/**
 * Atención libre: para cualquier especialidad, sin bloques propios. Solo motivo, nota en texto
 * libre y cierre. Es la opción «libre» que se ofrece junto a primera visita y seguimiento.
 */
const FREE_ATTENTION_TYPES: AttentionTypeDef[] = (Object.keys(SPECIALTY_LABEL) as SpecialtyKey[]).map((specialty) => ({
  key: `${specialty}.libre`,
  specialty,
  name: "Atención libre",
  description: "Sin plantilla: motivo y nota con tus palabras.",
  kind: "other",
  noteFormat: "free",
  durationMinutes: 30,
  color: "#64748b",
  blocks: [],
}));

export const DEFAULT_ATTENTION_TYPES: AttentionTypeDef[] = [...SPECIALTY_ATTENTION_TYPES, ...FREE_ATTENTION_TYPES];

// ------------------------------------------------------------------- formatos de nota

/** Cómo se le explica cada formato a quien lo elige. */
export const NOTE_STYLES: Record<NoteFormat, { label: string; hint: string }> = {
  soap: { label: "En 4 partes", hint: "Qué cuenta, qué ves, qué piensas y qué harás (SOAP)." },
  dap: { label: "En 3 partes", hint: "Qué pasó, qué piensas y qué sigue (DAP)." },
  birp: { label: "Por sesión", hint: "Cómo llegó, qué hiciste, cómo respondió y qué sigue (BIRP)." },
  free: { label: "Libre", hint: "Un solo espacio para escribir." },
  none: { label: "Sin nota", hint: "Solo las preguntas de arriba." },
};

export const NOTE_FORMATS: Record<NoteFormat, { label: string; fields: Array<{ id: string; label: string; placeholder: string }> }> = {
  soap: {
    label: "SOAP",
    fields: [
      { id: "note.s", label: "S · Lo que cuenta", placeholder: "Lo que relata el paciente." },
      { id: "note.o", label: "O · Lo que observas y mides", placeholder: "Lo observado y medido." },
      { id: "note.a", label: "A · Qué concluyes", placeholder: "Interpretación clínica." },
      { id: "note.p", label: "P · Qué sigue", placeholder: "Qué se hará y qué se indica." },
    ],
  },
  dap: {
    label: "DAP",
    fields: [
      { id: "note.d", label: "D · Lo que trae y lo que observas", placeholder: "Lo que trae el paciente y lo observado en sesión." },
      { id: "note.a", label: "A · Qué concluyes", placeholder: "Lectura clínica de la sesión." },
      { id: "note.p", label: "P · Qué sigue", placeholder: "Próximos pasos y tareas." },
    ],
  },
  birp: {
    label: "BIRP",
    fields: [
      { id: "note.b", label: "B · Cómo llega", placeholder: "Cómo llega y se presenta." },
      { id: "note.i", label: "I · Lo que se hizo", placeholder: "Lo que se hizo en la sesión." },
      { id: "note.r", label: "R · Cómo respondió", placeholder: "Cómo respondió a la intervención." },
      { id: "note.p", label: "P · Qué sigue", placeholder: "Próximos pasos." },
    ],
  },
  free: {
    label: "Texto libre",
    fields: [{ id: "note.free", label: "Nota de la sesión", placeholder: "Escribe la evolución con tus palabras." }],
  },
  none: {
    label: "Pasos guiados",
    fields: [],
  },
};

/**
 * Que escribir en cada parte de la nota segun la especialidad. Reemplaza el texto de ayuda generico
 * ("Lo que relata el paciente") por ejemplos que si le sirven a quien atiende.
 */
export const NOTE_HINTS: Partial<Record<SpecialtyKey, Record<string, string>>> = {
  medicina: {
    "note.s": "Síntomas que cuenta el paciente, desde cuándo y qué los empeora o alivia.",
    "note.o": "Signos vitales y hallazgos del examen físico.",
    "note.a": "Diagnóstico o hipótesis diagnóstica.",
    "note.p": "Tratamiento, exámenes que se piden y cuándo vuelve.",
  },
  kinesiologia: {
    "note.s": "Cómo llega: dolor, qué actividades le cuestan y cómo toleró la sesión anterior.",
    "note.o": "Rango de movimiento, fuerza, pruebas y lo que se observó en la sesión.",
    "note.a": "Diagnóstico kinésico y cómo va respecto de la evaluación inicial.",
    "note.p": "Qué se hará en las próximas sesiones y ejercicios para la casa.",
  },
  nutricion: {
    "note.s": "Cómo le fue con la pauta, hambre, ansiedad por comer, síntomas digestivos y sueño.",
    "note.o": "Peso, IMC, cintura y composición corporal de hoy, comparados con el control anterior.",
    "note.a": "Diagnóstico nutricional (ej: sobrepeso, obesidad grado I) y lectura de la adherencia.",
    "note.p": "Calorías y cambios de la minuta, metas concretas para el próximo control.",
  },
  psicologia: {
    "note.d": "Lo que trae el paciente esta semana y lo observado en sesión (ánimo, afecto, discurso).",
    "note.a": "Lectura clínica: avances, patrones que aparecen y nivel de riesgo.",
    "note.p": "Foco de la próxima sesión y tareas entre sesiones.",
    "note.free": "Motivo, historia, lo trabajado en la sesión, riesgo y próximos pasos.",
  },
  matroneria: {
    "note.s": "Molestias, movimientos fetales, sangrado, pérdida de líquido u otros síntomas.",
    "note.o": "Presión, peso, altura uterina, latidos fetales y examen.",
    "note.a": "Evolución del embarazo o del control ginecológico.",
    "note.p": "Exámenes, suplementos, indicaciones y próximo control.",
  },
  "terapia-ocupacional": {
    "note.b": "Cómo llega y cómo se desempeña al inicio de la sesión.",
    "note.i": "Actividades y técnicas trabajadas hoy.",
    "note.r": "Cómo respondió: logros, dificultades y nivel de apoyo que necesitó.",
    "note.p": "Metas para la próxima sesión y tareas para la casa.",
  },
  dermo: {
    "note.s": "Lo que le preocupa al paciente, tiempo de evolución y tratamientos previos.",
    "note.o": "Descripción de la lesión o zona tratada (tipo, tamaño, ubicación) y fotos tomadas.",
    "note.a": "Diagnóstico y respuesta al tratamiento.",
    "note.p": "Procedimiento, cuidados en casa y próxima sesión.",
  },
  odontologia: {
    "note.s": "Lo que cuenta el paciente: dolor, desde cuándo, qué lo gatilla.",
    "note.o": "Hallazgos del examen y de las radiografías, con el número de pieza.",
    "note.a": "Diagnóstico por pieza.",
    "note.p": "Procedimiento de hoy, indicaciones y próxima etapa del plan.",
  },
  enfermeria: { "note.free": "Cómo llega, lo que se hizo hoy y lo que hay que vigilar." },
  "trabajo-social": { "note.free": "Lo conversado, los acuerdos y los próximos pasos." },
  fonoaudiologia: {
    "note.s": "Lo que cuenta el paciente o su familia y cómo le ha ido en la casa.",
    "note.o": "Desempeño observado en las actividades y pruebas.",
    "note.a": "Avance respecto de los objetivos.",
    "note.p": "Objetivos y actividades de la próxima sesión.",
  },
};

export const NOTE_FORMAT_KEYS = Object.keys(NOTE_FORMATS) as NoteFormat[];

/** Todos los ids de campo de un tipo, incluida la nota. Sirve para validar lo que llega del navegador. */
export function fieldIdsOf(type: Pick<AttentionTypeDef, "blocks" | "noteFormat">) {
  return new Set([...type.blocks.flatMap((b) => b.fields.map((f) => f.id)), ...NOTE_FORMATS[type.noteFormat].fields.map((f) => f.id)]);
}

export const findDefaultType = (key: string) => DEFAULT_ATTENTION_TYPES.find((t) => t.key === key) ?? null;

/** Donde la primera ficha de la lista no es la más común: la mayoría de las consultas de ginecología no son de embarazo. */
const USUAL: Partial<Record<SpecialtyKey, string>> = { matroneria: "matroneria.ginecologico" };

/**
 * La tarjeta mas probable: la que preselecciono recepcion; si no, la primera vez cuando el paciente
 * no tiene atenciones previas con esta especialidad; si no, el mismo tipo de seguimiento de la ultima vez
 * o el primer seguimiento de la lista.
 */
export function suggestType(types: AttentionTypeDef[], opts: { preselected?: string | null; previousVisits: number; lastTypeKey?: string | null; specialty?: SpecialtyKey }) {
  const visible = types;
  if (opts.preselected && visible.some((t) => t.key === opts.preselected)) return opts.preselected;
  const usual = opts.specialty ? visible.find((t) => t.key === USUAL[opts.specialty as SpecialtyKey])?.key : undefined;
  if (opts.previousVisits === 0) return usual ?? visible.find((t) => t.kind === "first")?.key ?? visible[0]?.key ?? null;
  // Si la última vez se usó una ficha general, se propone la de su especialidad.
  const last = visible.find((t) => t.key === opts.lastTypeKey && (t.custom || !opts.specialty || t.specialty === opts.specialty));
  if (last && last.kind !== "first" && last.kind !== "closure") return last.key;
  if (!last && usual) return usual;
  return visible.find((t) => t.kind === "followup")?.key ?? visible[0]?.key ?? null;
}

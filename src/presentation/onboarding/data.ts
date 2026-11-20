/**
 * Contenido del onboarding de la clínica: especialidades, preguntas y módulos.
 * Las claves (SpecialtyKey, TeamSize, etc.) son las que guarda /api/onboarding/complete.
 */
import {
  Activity,
  Baby,
  BellRing,
  Brain,
  Building2,
  CalendarDays,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Globe,
  Leaf,
  MessageCircle,
  Monitor,
  NotebookPen,
  Phone,
  Settings,
  Sparkles,
  Stethoscope,
  TrendingUp,
  User,
  Users,
  UsersRound,
  Wallet,
  Building,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type Option<K extends string> = {
  key: K;
  label: string;
  description?: string;
  Icon: LucideIcon;
};

// ---------------------------------------------------------------------------
// Especialidad
// ---------------------------------------------------------------------------

export const SPECIALTY_KEYS = [
  "kine",
  "psicologia",
  "medicina-general",
  "nutricion",
  "dermatologia",
  "terapia-ocupacional",
  "matrona",
  "mixta",
] as const;
export type SpecialtyKey = (typeof SPECIALTY_KEYS)[number];

export type Specialty = Option<SpecialtyKey> & {
  highlight: string;
  personalization: string[];
  /** Módulos que vienen marcados al llegar a "¿Qué quieres activar?". */
  modules: ModuleKey[];
};

export const SPECIALTIES: Specialty[] = [
  {
    key: "kine",
    label: "Kinesiología",
    Icon: Activity,
    description: "Sesiones, planes y rehabilitación",
    highlight: "El módulo de seguimiento ya viene listo para tus planes de sesiones.",
    personalization: [
      "Fichas con avance y evolución por sesión",
      "Planes de tratamiento con seguimiento",
      "Frecuencia y días de atención",
      "Alertas de próxima cita y alta",
    ],
    modules: ["agenda", "ficha", "seguimiento", "recordatorios", "cobros"],
  },
  {
    key: "psicologia",
    label: "Psicología",
    Icon: Brain,
    description: "Consultas, notas y evolución terapéutica",
    highlight: "Notas de sesión protegidas y seguimiento de objetivos terapéuticos.",
    personalization: [
      "Notas de sesión confidenciales",
      "Historial terapéutico del paciente",
      "Seguimiento de objetivos",
      "Control de pagos por consulta",
    ],
    modules: ["agenda", "ficha", "recordatorios", "reserva", "cobros"],
  },
  {
    key: "medicina-general",
    label: "Medicina general",
    Icon: Stethoscope,
    description: "Consultas, diagnósticos y derivaciones",
    highlight: "Ficha clínica completa con diagnósticos, recetas y derivaciones.",
    personalization: [
      "Fichas de consulta clínica",
      "Diagnósticos (CIE-10) y recetas",
      "Historial de enfermedades y alergias",
      "Urgencias y controles de seguimiento",
    ],
    modules: ["agenda", "ficha", "recordatorios", "cobros"],
  },
  {
    key: "nutricion",
    label: "Nutricionista",
    Icon: Leaf,
    description: "Controles, mediciones y planes alimentarios",
    highlight: "Fichas nutricionales con mediciones corporales y seguimiento de objetivos.",
    personalization: [
      "Fichas nutricionales con mediciones",
      "Planes alimentarios personalizados",
      "Seguimiento de peso y composición",
      "Control de objetivos y metas",
    ],
    modules: ["agenda", "ficha", "seguimiento", "recordatorios", "portal"],
  },
  {
    key: "dermatologia",
    label: "Dermatología",
    Icon: Sparkles,
    description: "Consultas, procedimientos y seguimiento",
    highlight: "Registro fotográfico de lesiones y seguimiento de tratamientos.",
    personalization: [
      "Fichas dermatológicas con fotografías",
      "Registro de procedimientos estéticos",
      "Historial de lesiones y tratamientos",
      "Control de tratamientos tópicos",
    ],
    modules: ["agenda", "ficha", "seguimiento", "reserva", "cobros"],
  },
  {
    key: "terapia-ocupacional",
    label: "Terapia ocupacional",
    Icon: Settings,
    description: "Evaluaciones funcionales y rehabilitación",
    highlight: "Evaluaciones de funcionalidad y planes de intervención adaptados.",
    personalization: [
      "Evaluaciones de funcionalidad",
      "Plan de intervención personalizado",
      "Seguimiento de actividades",
      "Objetivos terapéuticos por área",
    ],
    modules: ["agenda", "ficha", "seguimiento", "recordatorios"],
  },
  {
    key: "matrona",
    label: "Matrona / Obstetricia",
    Icon: Baby,
    description: "Control prenatal, parto y salud sexual",
    highlight: "Fichas de control prenatal con seguimiento semana a semana.",
    personalization: [
      "Fichas de control prenatal",
      "Seguimiento del embarazo",
      "Salud sexual y reproductiva",
      "Parto, puerperio y lactancia",
    ],
    modules: ["agenda", "ficha", "seguimiento", "recordatorios"],
  },
  {
    key: "mixta",
    label: "Clínica mixta",
    Icon: Building2,
    description: "Varias especialidades en un mismo espacio",
    highlight: "Cada profesional configura su propia ficha según su especialidad.",
    personalization: [
      "Fichas adaptadas por profesional",
      "Agenda multi-especialidad",
      "Gestión de equipo multidisciplinar",
      "Módulos configurables por rol",
    ],
    modules: ["agenda", "ficha", "recordatorios", "reserva", "cobros", "crm"],
  },
];

/** Las que se eligen en el onboarding: "mixta" no aparece, se deduce al elegir más de una. */
export const PICKER_SPECIALTIES = SPECIALTIES.filter((s) => s.key !== "mixta");

/** Valor de Clinic.clinicType: la especialidad si es una sola, "mixta" si son varias. */
export function clinicTypeOf(keys: SpecialtyKey[]): SpecialtyKey | null {
  if (keys.length === 0) return null;
  return keys.length === 1 ? keys[0] : "mixta";
}

/** Módulos recomendados para la combinación: la unión, en el orden de MODULE_KEYS. */
export function modulesFor(keys: SpecialtyKey[]): ModuleKey[] {
  const picked = new Set(SPECIALTIES.filter((s) => keys.includes(s.key)).flatMap((s) => s.modules));
  if (keys.length > 1) picked.add("crm");
  return MODULE_KEYS.filter((m) => picked.has(m));
}

/** "Kinesiología", "Kinesiología y Psicología", "Kinesiología, Psicología y Nutricionista". */
export function joinLabels(keys: SpecialtyKey[]) {
  const labels = SPECIALTIES.filter((s) => keys.includes(s.key)).map((s) => s.label);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} y ${labels[labels.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Equipo
// ---------------------------------------------------------------------------

export const TEAM_KEYS = ["solo", "2-5", "6-15", "16+"] as const;
export type TeamSize = (typeof TEAM_KEYS)[number];

export const TEAM_SIZES: Option<TeamSize>[] = [
  { key: "solo", label: "Solo yo", description: "Atiendo y administro mi consulta", Icon: User },
  { key: "2-5", label: "De 2 a 5 personas", description: "Un equipo chico, quizás con secretaria", Icon: Users },
  { key: "6-15", label: "De 6 a 15 personas", description: "Varios profesionales y recepción", Icon: UsersRound },
  { key: "16+", label: "Más de 15 personas", description: "Una o varias sedes", Icon: Building },
];

// ---------------------------------------------------------------------------
// Lo que más tiempo quita (multi) → cómo lo resuelve Zensya
// ---------------------------------------------------------------------------

export const PAIN_KEYS = ["confirmar", "inasistencias", "papel", "cobros", "equipo", "reportes"] as const;
export type PainKey = (typeof PAIN_KEYS)[number];

export const PAINS: Array<Option<PainKey> & { solution: string; module: ModuleKey }> = [
  {
    key: "confirmar",
    label: "Confirmar citas por WhatsApp o teléfono",
    Icon: MessageCircle,
    solution: "Recordatorios automáticos que el paciente confirma con un toque",
    module: "recordatorios",
  },
  {
    key: "inasistencias",
    label: "Pacientes que no llegan",
    Icon: CalendarDays,
    solution: "Aviso el día antes y la hora liberada vuelve a la agenda",
    module: "recordatorios",
  },
  {
    key: "papel",
    label: "Fichas en papel o Excel",
    Icon: FileSpreadsheet,
    solution: "Ficha clínica digital, con la estructura de tu especialidad",
    module: "ficha",
  },
  {
    key: "cobros",
    label: "Cobros y boletas",
    Icon: Wallet,
    solution: "Pagos por cita y boletas de honorarios desde la misma ficha",
    module: "cobros",
  },
  {
    key: "equipo",
    label: "Coordinar al equipo",
    Icon: Users,
    solution: "Agenda compartida por profesional, box y sede",
    module: "agenda",
  },
  {
    key: "reportes",
    label: "Reportes y códigos Fonasa",
    Icon: TrendingUp,
    solution: "Servicios con su código Fonasa y reportes del mes listos",
    module: "cobros",
  },
];

// ---------------------------------------------------------------------------
// Cómo agendan hoy
// ---------------------------------------------------------------------------

export const BOOKING_KEYS = ["whatsapp", "papel", "software", "online"] as const;
export type BookingKey = (typeof BOOKING_KEYS)[number];

export const BOOKING_METHODS: Option<BookingKey>[] = [
  { key: "whatsapp", label: "Por WhatsApp o teléfono", description: "Respondo cada mensaje a mano", Icon: Phone },
  { key: "papel", label: "Agenda de papel o Excel", description: "Anoto las horas yo o la secretaria", Icon: NotebookPen },
  { key: "software", label: "Con otro software", description: "Quiero cambiarme o probar Zensya", Icon: Monitor },
  { key: "online", label: "Ya tengo reserva online", description: "Los pacientes eligen su hora solos", Icon: Globe },
];

// ---------------------------------------------------------------------------
// Módulos
// ---------------------------------------------------------------------------

export const MODULE_KEYS = ["agenda", "ficha", "seguimiento", "recordatorios", "reserva", "cobros", "portal", "crm"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export const MODULES: Option<ModuleKey>[] = [
  { key: "agenda", label: "Agenda", description: "Citas por profesional, box y sede", Icon: CalendarDays },
  { key: "ficha", label: "Ficha clínica", description: "Historial y evolución del paciente", Icon: FileText },
  { key: "seguimiento", label: "Seguimiento", description: "Planes de sesiones y avance", Icon: ClipboardList },
  { key: "recordatorios", label: "Recordatorios", description: "Confirmación automática de citas", Icon: BellRing },
  { key: "reserva", label: "Reserva online", description: "Link para que agenden solos", Icon: Globe },
  { key: "cobros", label: "Cobros y boletas", description: "Pagos, boletas y liquidaciones", Icon: Wallet },
  { key: "portal", label: "Portal del paciente", description: "Sus citas y documentos en un lugar", Icon: User },
  { key: "crm", label: "CRM de pacientes", description: "Leads y seguimiento comercial", Icon: TrendingUp },
];

// ---------------------------------------------------------------------------
// Estimación de tiempo (pantalla de valor)
// ---------------------------------------------------------------------------

/**
 * Minutos por paciente que hoy se van en tareas que Zensya automatiza. Son supuestos explícitos
 * (se muestran al usuario bajo el gráfico), no cifras de estudios.
 */
export const MINUTES_PER_PATIENT = {
  confirmar: 2, // un mensaje o llamada para confirmar
  agendar: 2, // coordinar la hora por WhatsApp o teléfono
  papel: 3, // pasar la ficha de papel/Excel
  cobros: 1.5, // registrar el pago y emitir la boleta
} as const;

export type TimeRow = { label: string; minutes: number };

export function estimateWeeklyMinutes(patientsPerWeek: number, pains: PainKey[], booking: BookingKey | null): TimeRow[] {
  const rows: TimeRow[] = [];
  const n = Math.max(0, patientsPerWeek);
  if (pains.includes("confirmar") || pains.includes("inasistencias")) {
    rows.push({ label: "Confirmar citas", minutes: n * MINUTES_PER_PATIENT.confirmar });
  }
  if (booking === "whatsapp" || booking === "papel") {
    rows.push({ label: "Coordinar horas", minutes: n * MINUTES_PER_PATIENT.agendar });
  }
  if (pains.includes("papel")) {
    rows.push({ label: "Pasar fichas", minutes: n * MINUTES_PER_PATIENT.papel });
  }
  if (pains.includes("cobros")) {
    rows.push({ label: "Cobros y boletas", minutes: n * MINUTES_PER_PATIENT.cobros });
  }
  return rows;
}

export function formatHours(minutes: number) {
  const h = minutes / 60;
  if (h < 1) return `${Math.round(minutes)} min`;
  return `${h.toLocaleString("es-CL", { maximumFractionDigits: h < 10 ? 1 : 0 })} h`;
}

import type { SpecialtyKey } from "@/lib/clinical/attentionTypes";

/**
 * Opciones del paso "Resumen y firma": tecnicas y equipos por especialidad para el plan de sesiones
 * y destinos de derivacion. Nada de esto tiene precio: el cobro lo maneja recepcion.
 */
export const TECHNIQUES_BY_SPECIALTY: Record<SpecialtyKey | "traumatologia", string[]> = {
  kinesiologia: [
    "Ejercicio terapéutico",
    "Terapia manual",
    "TENS",
    "Ultrasonido",
    "Magnetoterapia",
    "Láser terapéutico",
    "Compresa húmeda caliente",
    "Crioterapia",
    "Vendaje neuromuscular",
    "Punción seca",
    "Onda corta",
    "Reeducación postural",
  ],
  traumatologia: ["Inmovilización", "Infiltración", "Imágenes (Rx / RM / Eco)", "Evaluación quirúrgica"],
  medicina: ["Exámenes de laboratorio", "Imágenes", "Control de presión", "Control de glicemia"],
  nutricion: ["Pauta alimentaria", "Bioimpedancia", "Educación alimentaria", "Plan de actividad física", "Suplementación"],
  psicologia: ["Terapia cognitivo conductual", "Psicoeducación", "Mindfulness", "Terapia sistémica", "EMDR", "Tareas entre sesiones"],
  matroneria: ["Ecografía", "Exámenes prenatales", "Consejería", "Ejercicios de suelo pélvico", "Educación prenatal"],
  "terapia-ocupacional": ["Entrenamiento AVD", "Motricidad fina", "Integración sensorial", "Ayudas técnicas", "Adaptación del hogar o puesto"],
  dermo: ["Peeling", "Láser", "Limpieza facial", "Hidratación", "Fotoprotección", "Toxina botulínica"],
  odontologia: ["Destartraje", "Obturación", "Endodoncia", "Exodoncia", "Sellantes", "Fluoración", "Prótesis", "Ortodoncia"],
  enfermeria: ["Curación", "Control de presión", "Control de glicemia", "Administración de medicamentos", "Retiro de puntos", "Educación en autocuidado"],
  "trabajo-social": ["Informe social", "Postulación a beneficios", "Coordinación con el municipio", "Visita a la casa", "Entrevista con la familia"],
  fonoaudiologia: ["Terapia de lenguaje", "Terapia de habla", "Terapia vocal", "Terapia de deglución", "Estimulación auditiva", "Fluidez"],
};

export const REFERRAL_TARGETS: Array<{ label: string; key: keyof typeof TECHNIQUES_BY_SPECIALTY }> = [
  { label: "Kinesiología", key: "kinesiologia" },
  { label: "Traumatología", key: "traumatologia" },
  { label: "Medicina general", key: "medicina" },
  { label: "Nutrición", key: "nutricion" },
  { label: "Psicología", key: "psicologia" },
  { label: "Matronería", key: "matroneria" },
  { label: "Terapia ocupacional", key: "terapia-ocupacional" },
  { label: "Dermatología", key: "dermo" },
  { label: "Odontología", key: "odontologia" },
  { label: "Fonoaudiología", key: "fonoaudiologia" },
  { label: "Enfermería", key: "enfermeria" },
  { label: "Trabajo social", key: "trabajo-social" },
];

/** Especialidades que trabajan por sesiones: solo ahi tiene sentido sugerir cuantas y cada cuanto. */
export const SESSION_BASED = new Set<string>(["kinesiologia", "psicologia", "nutricion", "terapia-ocupacional", "dermo", "fonoaudiologia"]);

export const REFERRAL_PRIORITIES = [
  { value: "normal", label: "Normal" },
  { value: "preferente", label: "Preferente" },
  { value: "urgente", label: "Urgente" },
] as const;

export type ReferralPriority = (typeof REFERRAL_PRIORITIES)[number]["value"];

/** Frases de un toque para el motivo de consulta, segun la especialidad. */
export const COMPLAINT_PHRASES: Record<SpecialtyKey, string[]> = {
  medicina: ["Control programado", "Dolor", "Curación", "Resultado de exámenes", "Certificado"],
  kinesiologia: ["Dolor lumbar", "Dolor cervical", "Esguince", "Post operatorio", "Lesión deportiva"],
  nutricion: ["Quiere bajar de peso", "Control de peso", "Aumentar masa muscular", "Diabetes o resistencia a la insulina", "Mejorar hábitos"],
  psicologia: ["Ansiedad", "Ánimo bajo", "Problemas de sueño", "Duelo", "Conflictos de pareja o familia"],
  matroneria: ["Control prenatal", "Control ginecológico", "Anticoncepción", "Control post parto"],
  "terapia-ocupacional": ["Evaluación de autonomía", "Motricidad fina", "Adaptación del puesto", "Rehabilitación"],
  dermo: ["Manchas", "Acné", "Lunar", "Caída de pelo", "Tratamiento estético"],
  odontologia: ["Dolor dental", "Control y limpieza", "Caries", "Encías que sangran", "Pieza fracturada", "Continuar tratamiento"],
  enfermeria: ["Curación", "Control de presión", "Inyección indicada", "Retiro de puntos", "Control de glicemia"],
  "trabajo-social": ["Necesita un beneficio", "Informe social", "Cuidados en la casa", "Problemas en la familia"],
  fonoaudiologia: ["Retraso del lenguaje", "Dificultad para pronunciar", "Disfonía", "Dificultad para tragar", "Tartamudez", "Pérdida auditiva"],
};

/** Hallazgos de un toque para el examen físico. */
export const EXAM_PHRASES = ["Buen estado general", "Sin signos de alarma", "Examen segmentario normal", "Herida sin signos de infección"];

/** Indicaciones al paciente: texto de ayuda y frases de un toque por especialidad. */
export const INDICATIONS_BY_SPECIALTY: Record<SpecialtyKey, { placeholder: string; phrases: string[] }> = {
  medicina: { placeholder: "Reposo relativo 48 h, control si aparece fiebre...", phrases: ["Reposo relativo 48 h", "Tomar abundante agua", "Consultar en urgencias si empeora", "Volver si aparece fiebre", "Seguir con el tratamiento indicado"] },
  kinesiologia: {
    placeholder: "Ejercicios para la casa, frío o calor local, qué evitar...",
    phrases: ["Ejercicios en casa 2 veces al día", "Calor local 20 min", "Hielo 15 min si se inflama", "Evitar cargar peso", "Volver si aumenta el dolor"],
  },
  nutricion: {
    placeholder: "Metas para el próximo control: comidas, agua, actividad física...",
    phrases: ["Comer 4 a 5 veces al día", "8 vasos de agua al día", "Evitar bebidas y jugos azucarados", "Caminar 30 minutos diarios", "Anotar lo que come para el próximo control"],
  },
  psicologia: { placeholder: "Tareas entre sesiones, ejercicios de respiración, registro...", phrases: ["Registro diario de emociones", "Respiración diafragmática 5 min", "Higiene del sueño", "Contactar urgencias si hay riesgo"] },
  matroneria: { placeholder: "Suplementos, exámenes, signos de alarma...", phrases: ["Ácido fólico diario", "Consultar si hay sangrado o pérdida de líquido", "Traer exámenes al próximo control"] },
  "terapia-ocupacional": { placeholder: "Actividades para la casa y adaptaciones...", phrases: ["Practicar actividades en casa", "Usar la ayuda técnica indicada", "Pausas activas cada hora"] },
  dermo: { placeholder: "Cuidados en casa después del procedimiento...", phrases: ["Protector solar cada 3 horas", "No exponerse al sol 7 días", "No usar maquillaje 24 h", "Hidratar 2 veces al día"] },
  odontologia: {
    placeholder: "Cuidados después del procedimiento, higiene, signos de alarma...",
    phrases: ["No comer hasta que pase la anestesia", "Cepillado 3 veces al día e hilo dental", "No enjuagar fuerte por 24 h", "Frío local si hay inflamación", "Consultar si sangra o hay fiebre"],
  },
  enfermeria: {
    placeholder: "Cómo cuidar la herida, cuándo volver, qué vigilar…",
    phrases: ["Mantener el apósito limpio y seco", "No mojar la herida por 24 h", "Tomarse la presión todos los días y anotarla", "Volver si hay fiebre, pus o más dolor"],
  },
  "trabajo-social": {
    placeholder: "Papeles que debe traer, dónde ir, a quién llamar…",
    phrases: ["Traer el Registro Social de Hogares", "Pedir hora en el municipio", "Traer los documentos a la próxima hora"],
  },
  fonoaudiologia: {
    placeholder: "Ejercicios y actividades para la casa...",
    phrases: ["Practicar los ejercicios 10 minutos al día", "Leer cuentos en voz alta", "Hidratación y reposo de la voz", "Comer sentado y con bocados pequeños"],
  },
};

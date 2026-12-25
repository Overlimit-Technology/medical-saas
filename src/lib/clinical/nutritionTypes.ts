/**
 * Tipos de atencion de nutricion. No usan SOAP: son un flujo guiado por pasos con campos
 * estructurados y un campo de "Observaciones" opcional al final de cada paso.
 *
 * Primera consulta: 1 Motivo y objetivos · 2 Mediciones · 3 Anamnesis alimentaria · 4 Modulo IA ·
 * 5 Prescripcion · (despues: minuta, contenido complementario, derivacion, control y entrega).
 * Control: precarga lo anterior (campos con carry) y solo se edita lo que cambio.
 */
import type { AttentionBlock, AttentionField, AttentionTypeDef } from "./attentionTypes";

// ------------------------------------------------------------------ opciones

export const NUTRITION_GOALS = [
  "Bajar de peso",
  "Ganar masa muscular",
  "Mantener el peso",
  "Mejorar hábitos",
  "Rendimiento deportivo",
  "Controlar una enfermedad",
  "Embarazo o lactancia",
  "Otro",
];

export const NUTRITION_PATHOLOGIES = ["Diabetes", "Resistencia a la insulina", "Colesterol alto", "Triglicéridos altos", "Hipertensión", "Hígado graso", "Hipotiroidismo", "SOP"];

export const ACTIVITY_LEVELS = ["Sedentario", "Liviano", "Moderado", "Intenso"];

/** Tiempos de comida posibles, en orden del dia. La clave se usa en la tabla de porciones y en la minuta. */
export const MEAL_TIMES = [
  { key: "desayuno", label: "Desayuno", time: "08:00" },
  { key: "colacionAm", label: "Colación AM", time: "11:00" },
  { key: "almuerzo", label: "Almuerzo", time: "13:30" },
  { key: "colacionPm", label: "Colación PM", time: "17:00" },
  { key: "once", label: "Once", time: "18:30" },
  { key: "cena", label: "Cena", time: "21:00" },
] as const;

export type MealKey = (typeof MEAL_TIMES)[number]["key"];

/** Grupos de la tabla de porciones (mismos de la pauta de referencia). */
export const FOOD_GROUPS = [
  { key: "cereales", label: "Cereales" },
  { key: "frutas", label: "Frutas" },
  { key: "verduras", label: "Verduras" },
  { key: "lacteos", label: "Lácteos" },
  { key: "carnes", label: "Carnes y proteínas" },
  { key: "grasas", label: "Aceites y grasas" },
] as const;

export type FoodGroupKey = (typeof FOOD_GROUPS)[number]["key"];

// ------------------------------------------------------------------ campos

const obs = (step: string, placeholder = "Lo que quieras agregar de este paso."): AttentionField => ({
  id: `nutri.obs.${step}`,
  label: "Observaciones",
  kind: "longtext",
  placeholder,
  width: "full",
  more: true,
});

const weight: AttentionField = { id: "body.weight", label: "Peso", kind: "number", unit: "kg", min: 2, max: 400, step: 0.1, carry: true, fresh: true };
const height: AttentionField = { id: "body.height", label: "Talla", kind: "number", unit: "cm", min: 40, max: 230, step: 0.5, carry: true };
const waist: AttentionField = { id: "body.waist", label: "Cintura", kind: "number", unit: "cm", min: 30, max: 250, step: 0.5, carry: true, fresh: true };
const activity: AttentionField = {
  id: "nutri.activityLevel",
  label: "Nivel de actividad física",
  kind: "list",
  options: ACTIVITY_LEVELS,
  carry: true,
  help: "Liviano: camina a diario. Moderado: ejercicio 3 a 5 veces por semana. Intenso: entrena casi todos los días.",
};
const sex: AttentionField = { id: "nutri.sex", label: "Sexo (para el gasto basal)", kind: "list", options: ["Femenino", "Masculino"], carry: true, help: "Solo si la ficha no lo tiene." };

const bioimpedance: AttentionBlock = {
  id: "bioimpedance",
  title: "Composición corporal",
  description: "Solo si tienes el equipo.",
  step: "measures",
  fields: [
    { id: "body.fat", label: "Grasa corporal", kind: "number", unit: "%", min: 2, max: 75, step: 0.1, carry: true, fresh: true, more: true },
    { id: "body.muscle", label: "Masa muscular", kind: "number", unit: "kg", min: 5, max: 120, step: 0.1, carry: true, fresh: true, more: true },
    { id: "body.visceral", label: "Grasa visceral", kind: "number", unit: "nivel", min: 1, max: 60, step: 1, carry: true, fresh: true, more: true },
    { id: "body.water", label: "Agua corporal", kind: "number", unit: "%", min: 20, max: 80, step: 0.1, carry: true, fresh: true, more: true },
  ],
};

/** Requerimiento final: lo decide la nutricionista; la sugerencia del calculo solo lo precarga. */
const requirement: AttentionBlock = {
  id: "requirement",
  title: "Cuánto necesita al día",
  description: "El cálculo de arriba es una referencia. Con lo que pongas aquí se arman las porciones.",
  step: "measures",
  fields: [
    { id: "nutri.strategy", label: "Estrategia", kind: "list", options: ["Mantener", "Déficit", "Superávit", "Alta en proteína"], carry: true },
    { id: "nutri.kcalTarget", label: "Kilocalorías al día", kind: "number", unit: "kcal", min: 800, max: 5000, step: 10, carry: true },
    { id: "nutri.protein", label: "Proteínas", kind: "number", unit: "g al día", min: 10, max: 400, carry: true, more: true },
    { id: "nutri.carbs", label: "Carbohidratos", kind: "number", unit: "g al día", min: 10, max: 800, carry: true, more: true },
    { id: "nutri.fat", label: "Grasas", kind: "number", unit: "g al día", min: 5, max: 300, carry: true, more: true },
    obs("measures"),
  ],
};

/** 3 pasos + "Resumen y firma" = 4 en total. */
const STEPS_FIRST: NonNullable<AttentionTypeDef["steps"]> = [
  { id: "goals", label: "Paciente y hábitos", caption: "Por qué viene, qué quiere lograr y cómo come hoy.", withIntake: true },
  { id: "measures", label: "Mediciones", caption: "Peso, talla y cuánto necesita. Las cuentas salen solas." },
  { id: "plan", label: "Plan", caption: "Gustos, metas de la etapa y porciones diarias." },
];

const goalsBlock: AttentionBlock = {
  id: "goals",
  title: "Qué quiere lograr",
  step: "goals",
  fields: [
    { id: "nutri.goals", label: "Objetivos", kind: "checklist", options: NUTRITION_GOALS, carry: true, width: "full" },
    { id: "nutri.pathologies", label: "Enfermedades por controlar", kind: "checklist", options: NUTRITION_PATHOLOGIES, carry: true, width: "full", showIf: { id: "nutri.goals", value: "Controlar una enfermedad" } },
    { id: "nutri.goalsText", label: "Objetivo específico", kind: "longtext", placeholder: "Ej: bajar 6 kg antes de marzo sin dejar de entrenar fútbol los sábados.", carry: true, width: "full" },
  ],
};

const measuresBlock: AttentionBlock = {
  id: "body",
  title: "Peso y medidas",
  description: "Edad y sexo se toman de la ficha.",
  step: "measures",
  fields: [weight, height, waist, activity, sex],
};

const anamnesisBlocks: AttentionBlock[] = [
  {
    id: "day",
    title: "Un día normal",
    step: "goals",
    fields: [
      {
        id: "nutri.dayStory",
        label: "¿Cómo es un día normal tuyo?",
        kind: "longtext",
        placeholder: "Ej: me levanto a las 8, no desayuno porque tengo clases, en la u como algo rápido a las 12, llego a la casa a las 7 y ceno lo que haya...",
        width: "full",
      },
      { id: "nutri.meals", label: "Tiempos de comida que hace hoy", kind: "mealtimes", carry: true, width: "full", help: "Marca los que hace y su horario aproximado." },
    ],
  },
  {
    id: "context",
      title: "Cómo se organiza",
    step: "goals",
    fields: [
      { id: "nutri.occupation", label: "Estudia o trabaja", kind: "list", options: ["Estudia", "Trabaja", "Estudia y trabaja", "Ninguno"], carry: true, more: true },
      { id: "nutri.schedule", label: "Horario", kind: "text", placeholder: "Ej: lunes a viernes de 8 a 18", carry: true, more: true },
      { id: "nutri.cook", label: "Quién cocina", kind: "list", options: ["Él o ella", "Familia", "Pareja", "Compra hecha"], carry: true },
      { id: "nutri.cookTime", label: "Tiempo para cocinar", kind: "list", options: ["Casi nada", "Poco", "Suficiente"], carry: true, more: true },
      { id: "nutri.eatPlace", label: "Dónde come", kind: "checklist", options: ["Casa", "Universidad", "Trabajo", "Casino", "Calle o delivery"], carry: true, width: "full", more: true },
      { id: "nutri.budget", label: "Presupuesto", kind: "list", options: ["Bajo", "Medio", "Alto"], carry: true, more: true },
    ],
  },
  {
    id: "intakes",
    title: "Qué consume",
    step: "goals",
    fields: [
      { id: "nutri.water", label: "Agua al día", kind: "number", unit: "vasos", min: 0, max: 30, carry: true },
      { id: "nutri.alcohol", label: "Alcohol", kind: "list", options: ["Nunca", "Ocasional", "Fines de semana", "Varias veces por semana"], carry: true, more: true },
      { id: "nutri.sugaryDrinks", label: "Bebidas o jugos azucarados", kind: "list", options: ["Nunca", "1 a 2 por semana", "Casi diario", "Diario"], carry: true },
      { id: "nutri.fastFood", label: "Comida rápida", kind: "list", options: ["Nunca", "1 vez por semana", "2 a 3 por semana", "Más de 3"], carry: true, more: true },
      { id: "nutri.tobacco", label: "Tabaco o vapeo", kind: "list", options: ["No fuma", "Ocasional", "Diario"], carry: true, more: true },
      { id: "nutri.drugs", label: "Otras drogas", kind: "list", options: ["No consume", "Ocasional", "Frecuente"], carry: true, more: true },
      { id: "nutri.stimulants", label: "Café o bebidas energéticas", kind: "list", options: ["No", "1 al día", "2 o más al día"], carry: true, more: true },
      { id: "nutri.sleep", label: "Horas de sueño", kind: "number", unit: "horas", min: 2, max: 14, step: 0.5, carry: true, more: true },
      { id: "nutri.supplements", label: "Suplementos", kind: "chips", options: ["Proteína en polvo", "Creatina", "Vitamina D", "Multivitamínico", "Omega 3", "Hierro"], carry: true, width: "full", more: true },
    ],
  },
  {
    id: "exercise",
    title: "Actividad física",
    step: "goals",
    fields: [
      { id: "nutri.exerciseType", label: "Tipo", kind: "chips", options: ["Caminar", "Gimnasio", "Fútbol", "Running", "Ciclismo", "Natación", "Yoga o pilates", "Ninguna"], carry: true, width: "full" },
      { id: "nutri.exerciseFreq", label: "Veces por semana", kind: "number", unit: "veces", min: 0, max: 14, carry: true },
      { id: "nutri.exerciseTime", label: "Horario", kind: "text", placeholder: "Ej: en la tarde después del trabajo", carry: true, more: true },
      obs("goals"),
    ],
  },
];

const aiBlock: AttentionBlock = {
  id: "ai",
  title: "Gustos y preferencias",
  step: "plan",
  fields: [
    { id: "nutri.likes", label: "Alimentos que le gustan", kind: "chips", options: ["Pollo", "Huevo", "Palta", "Legumbres", "Pescado", "Yogur", "Frutas", "Pan integral", "Arroz", "Pastas"], carry: true, width: "full", more: true },
    { id: "nutri.dislikes", label: "No le gustan o no come", kind: "chips", options: ["Pescado", "Brócoli", "Legumbres", "Leche", "Cerdo", "Huevo", "Palta"], carry: true, width: "full" },
    { id: "nutri.allergies", label: "Alergias e intolerancias", kind: "chips", options: ["Lactosa", "Gluten", "Mariscos", "Maní", "Frutos secos", "Huevo"], carry: true, width: "full", help: "Se precargan desde la ficha del paciente." },
    { id: "nutri.dietType", label: "Tipo de alimentación", kind: "checklist", options: ["Omnívora", "Vegetariana", "Vegana", "Sin gluten", "Sin lactosa", "Otra"], carry: true, width: "full" },
    { id: "nutri.preparations", label: "Preparaciones que prefiere o sabe hacer", kind: "chips", options: ["Guisos", "Al horno", "Ensaladas", "Sándwich", "A la plancha", "Salteados", "Sopas", "Batidos"], carry: true, width: "full", more: true },
    { id: "nutri.practical", label: "Restricciones prácticas", kind: "chips", options: ["Lleva almuerzo en lonchera", "No tiene microondas en el trabajo", "Come en el casino", "Poco tiempo en la mañana", "Turnos de noche"], carry: true, width: "full", more: true },
    { id: "nutri.aiInstructions", label: "Indicaciones para la IA", kind: "longtext", placeholder: "Ej: más opciones con legumbres, pescado 2 veces por semana, que el desayuno sea rápido.", carry: true, width: "full", more: true },
  ],
};

const prescriptionBlock: AttentionBlock = {
  id: "prescription",
  title: "Metas y porciones",
  step: "plan",
  fields: [
    { id: "nutri.stageGoals", label: "Metas de la etapa", kind: "chips", options: [], carry: true, width: "full", help: "Una por línea. Usa \"Sugerir metas\" para partir." },
    { id: "nutri.highlight", label: "Nota destacada", kind: "text", placeholder: "Los requerimientos se irán ajustando según tu evolución.", carry: true, width: "full", more: true },
    { id: "nutri.portions", label: "Porciones diarias", kind: "portions", carry: true, width: "full" },
    obs("plan"),
  ],
};

// ------------------------------------------------------------------ tipos

export const NUTRITION_TYPES: AttentionTypeDef[] = [
  {
    key: "nutricion.primera",
    specialty: "nutricion",
    name: "Primera consulta",
    description: "Objetivos, hábitos, medidas y porciones para armar la pauta.",
    kind: "first",
    noteFormat: "none",
    durationMinutes: 60,
    color: "#50c9d5",
    steps: STEPS_FIRST,
    blocks: [
      goalsBlock,
      measuresBlock,
      bioimpedance,
      requirement,
      ...anamnesisBlocks,
      { ...aiBlock, fields: [...aiBlock.fields] },
      prescriptionBlock,
    ],
  },
  {
    key: "nutricion.control",
    specialty: "nutricion",
    name: "Control",
    description: "Cómo le fue, medidas de hoy y ajustes a la pauta.",
    kind: "followup",
    noteFormat: "none",
    durationMinutes: 30,
    color: "#6250d6",
    steps: [
      { id: "adherence", label: "Cómo le fue", caption: "Qué pudo seguir de la pauta anterior.", withIntake: true },
      { id: "measures", label: "Mediciones", caption: "Al lado de cada valor ves el anterior." },
      { id: "plan", label: "Plan", caption: "Gustos (vienen del control anterior), metas y porciones." },
    ],
    blocks: [
      {
        id: "adherence",
        title: "Cómo le fue con la pauta",
        step: "adherence",
        fields: [
          { id: "nutri.adherence", label: "Cuánto la siguió", kind: "scale", min: 0, max: 10, carry: true, fresh: true, help: "0 no la siguió, 10 la cumplió completa." },
          { id: "nutri.adherenceHard", label: "Qué le costó", kind: "checklist", options: ["Horarios", "Colaciones", "Fines de semana", "Ansiedad o picoteo", "Cocinar", "Porciones", "Agua"], width: "full" },
          { id: "nutri.adherenceLiked", label: "Qué le gustó", kind: "chips", options: [], width: "full", more: true },
          { id: "nutri.adherenceNotes", label: "Qué no cumplió y por qué", kind: "longtext", width: "full" },
          obs("adherence"),
        ],
      },
      measuresBlock,
      bioimpedance,
      requirement,
      aiBlock,
      prescriptionBlock,
    ],
  },
];

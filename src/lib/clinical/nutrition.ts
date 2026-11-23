/**
 * Calculos de la consulta de nutricion a partir de los campos del modulo (body.weight, body.height...).
 * Formulas de uso habitual en adultos: IMC (OMS), indice cintura/cadera, gasto basal con
 * Mifflin-St Jeor por el factor de actividad, y una sugerencia de kcal y macros segun el objetivo.
 * Todo es referencia: la nutricionista define el requerimiento final.
 */
import { FOOD_GROUPS, MEAL_TIMES, type FoodGroupKey, type MealKey } from "./nutritionTypes";

export type NutritionInput = {
  weight: number | null;
  height: number | null;
  waist: number | null;
  hip: number | null;
  age: number | null;
  gender: string | null;
  activity: string | null;
  goals?: string[];
};

export type NutritionSummary = {
  bmi: number | null;
  bmiLabel: string | null;
  bmiTone: "low" | "ok" | "warn" | "high" | null;
  healthyMin: number | null;
  healthyMax: number | null;
  whr: number | null;
  whrHigh: boolean | null;
  basal: number | null;
  total: number | null;
  activityFactor: number | null;
  suggestion: NutritionSuggestion | null;
};

export type NutritionSuggestion = {
  strategy: "Mantener" | "Déficit" | "Superávit" | "Alta en proteína";
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  reason: string;
};

const ACTIVITY_FACTOR: Record<string, number> = {
  Sedentario: 1.2,
  Sedentaria: 1.2,
  Liviano: 1.375,
  Ligera: 1.375,
  Moderado: 1.55,
  Moderada: 1.55,
  Intenso: 1.725,
  Intensa: 1.725,
};

export const toNumber = (raw: string | undefined | null) => {
  if (!raw) return null;
  const n = Number(String(raw).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function parseJsonList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    // Valores antiguos guardados como texto: "pollo, palta, yogur".
    return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  }
}

function sexOf(gender: string | null): "m" | "f" | null {
  const g = (gender ?? "").trim().toLowerCase();
  if (/^(m|masc|hombre|male)/.test(g)) return "m";
  if (/^(f|fem|mujer|female)/.test(g)) return "f";
  return null;
}

function bmiCategory(bmi: number): { label: string; tone: NutritionSummary["bmiTone"] } {
  if (bmi < 18.5) return { label: "Bajo peso", tone: "low" };
  if (bmi < 25) return { label: "Normal", tone: "ok" };
  if (bmi < 30) return { label: "Sobrepeso", tone: "warn" };
  if (bmi < 35) return { label: "Obesidad grado 1", tone: "high" };
  if (bmi < 40) return { label: "Obesidad grado 2", tone: "high" };
  return { label: "Obesidad grado 3", tone: "high" };
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const round10 = (n: number) => Math.round(n / 10) * 10;

/**
 * Sugerencia de kcal y macros segun el objetivo. Proteina por kg de peso de referencia (con IMC 30 o
 * mas se usa el peso ajustado), grasas al 28% y el resto en carbohidratos.
 */
function suggest(total: number, basal: number, weight: number, heightM: number, bmi: number, goals: string[]): NutritionSuggestion {
  const ideal = 24.9 * heightM * heightM;
  const refWeight = bmi >= 30 ? ideal + 0.25 * (weight - ideal) : weight;
  let strategy: NutritionSuggestion["strategy"] = "Mantener";
  let kcal = total;
  let proteinPerKg = 1.2;
  let reason = "Mantención: gasto total estimado.";

  if (goals.includes("Bajar de peso")) {
    strategy = "Déficit";
    kcal = Math.max(basal, total * 0.8);
    proteinPerKg = 1.5;
    reason = "Déficit de 20% sobre la mantención, sin bajar del gasto basal.";
  } else if (goals.includes("Ganar masa muscular")) {
    strategy = "Superávit";
    kcal = total * 1.1;
    proteinPerKg = 1.8;
    reason = "Superávit de 10% con proteína alta para ganar masa muscular.";
  } else if (goals.includes("Rendimiento deportivo")) {
    strategy = "Alta en proteína";
    proteinPerKg = 1.6;
    reason = "Mantención con proteína alta para rendimiento.";
  }

  kcal = round10(kcal);
  const protein = Math.round(proteinPerKg * refWeight);
  const fat = Math.round((kcal * 0.28) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { strategy, kcal, protein, carbs, fat, reason };
}

export function nutritionSummary(input: NutritionInput): NutritionSummary {
  const { weight, height, waist, hip, age, activity } = input;
  const sex = sexOf(input.gender);
  const m = height ? height / 100 : null;

  const bmi = weight && m ? round(weight / (m * m)) : null;
  const cat = bmi ? bmiCategory(bmi) : null;
  const whr = waist && hip ? round(waist / hip, 2) : null;
  const factor = activity ? ACTIVITY_FACTOR[activity] ?? null : null;
  const basal = weight && height && age !== null && sex ? Math.round(10 * weight + 6.25 * height - 5 * age + (sex === "m" ? 5 : -161)) : null;
  const total = basal && factor ? round10(basal * factor) : null;

  return {
    bmi,
    bmiLabel: cat?.label ?? null,
    bmiTone: cat?.tone ?? null,
    healthyMin: m ? round(18.5 * m * m) : null,
    healthyMax: m ? round(24.9 * m * m) : null,
    whr,
    whrHigh: whr !== null && sex ? whr > (sex === "m" ? 0.9 : 0.85) : null,
    basal,
    total,
    activityFactor: factor,
    suggestion: total && basal && weight && m && bmi ? suggest(total, basal, weight, m, bmi, input.goals ?? []) : null,
  };
}

/** Lee los campos del modulo; la talla puede venir de la consulta anterior (en un control no se mide). */
export function nutritionFromBlocks(
  blocks: Record<string, string> | undefined,
  patient: { age: number | null; gender: string | null },
  previous?: Record<string, { value: string }>
) {
  const get = (id: string) => toNumber(blocks?.[id]) ?? null;
  const prev = (id: string) => previous?.[id]?.value;
  return nutritionSummary({
    weight: get("body.weight"),
    height: get("body.height") ?? toNumber(prev("body.height")),
    waist: get("body.waist"),
    hip: get("body.hip"),
    age: patient.age,
    gender: patient.gender || blocks?.["nutri.sex"] || prev("nutri.sex") || null,
    activity: blocks?.["nutri.activityLevel"] || blocks?.["nutri.activity"] || prev("nutri.activityLevel") || null,
    goals: parseJsonList(blocks?.["nutri.goals"]),
  });
}

// ------------------------------------------------------------------ porciones

/**
 * Kilocalorias aproximadas por porcion de intercambio (referencia chilena). Aceites y grasas usa la
 * porcion de "alimentos ricos en lipidos" (1/2 palta chica, 5 nueces, 1 cdta de aceite x 2...).
 */
export const KCAL_PER_PORTION: Record<FoodGroupKey, number> = {
  cereales: 140,
  frutas: 65,
  verduras: 30,
  lacteos: 70,
  carnes: 65,
  grasas: 90,
};

export type PortionTable = Partial<Record<MealKey, Partial<Record<FoodGroupKey, number>>>>;

export function parsePortions(raw: string | undefined | null): PortionTable {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as PortionTable) : {};
  } catch {
    return {};
  }
}

export function portionTotals(table: PortionTable) {
  const totals = Object.fromEntries(FOOD_GROUPS.map((g) => [g.key, 0])) as Record<FoodGroupKey, number>;
  for (const row of Object.values(table)) {
    for (const g of FOOD_GROUPS) totals[g.key] += row?.[g.key] ?? 0;
  }
  const kcal = FOOD_GROUPS.reduce((sum, g) => sum + totals[g.key] * KCAL_PER_PORTION[g.key], 0);
  return { totals, kcal: Math.round(kcal) };
}

/** Tiempos de comida marcados en la anamnesis ({ desayuno: "08:00", ... }); si no hay, los 4 de la pauta modelo. */
export function mealsFrom(raw: string | undefined | null): MealKey[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string>;
      const keys = MEAL_TIMES.map((m) => m.key).filter((k) => k in parsed);
      if (keys.length) return keys;
    } catch {
      /* sigue */
    }
  }
  return ["desayuno", "colacionAm", "almuerzo", "once"];
}

/**
 * Distribucion sugerida que se acerca a las kcal objetivo: verduras y proteina en las comidas
 * principales, lacteo y fruta en desayuno y colaciones, grasas repartidas, y los cereales al final
 * para completar las calorias. Es un punto de partida: la nutricionista la ajusta celda a celda.
 */
export function suggestPortions(meals: MealKey[], kcalTarget: number): PortionTable {
  const table: PortionTable = {};
  const main = meals.filter((m) => m === "almuerzo" || m === "cena" || (m === "once" && !meals.includes("cena")));
  const small = meals.filter((m) => m === "colacionAm" || m === "colacionPm");
  for (const m of meals) table[m] = {};
  const add = (m: MealKey, g: FoodGroupKey, n: number) => {
    const row = (table[m] ??= {});
    row[g] = (row[g] ?? 0) + n;
  };

  if (meals.includes("desayuno")) {
    add("desayuno", "cereales", 1);
    add("desayuno", "lacteos", 1);
    add("desayuno", "carnes", 1);
    add("desayuno", "frutas", 1);
  }
  for (const m of main) {
    add(m, "verduras", 2);
    add(m, "carnes", 2);
    add(m, "cereales", 2);
    add(m, "grasas", 1);
  }
  small.forEach((m, i) => {
    add(m, "frutas", 1);
    add(m, i === 0 ? "grasas" : "lacteos", 1);
  });
  if (meals.includes("once") && !main.includes("once")) {
    add("once", "cereales", 1);
    add("once", "lacteos", 1);
  }

  // Ajusta con cereales (o los quita) hasta quedar cerca de la meta.
  const order: MealKey[] = (["desayuno", "almuerzo", "once", "cena"] as MealKey[]).filter((m) => meals.includes(m));
  let guard = 0;
  while (guard++ < 30 && order.length) {
    const diff = kcalTarget - portionTotals(table).kcal;
    if (Math.abs(diff) < KCAL_PER_PORTION.cereales / 2) break;
    const target = order[guard % order.length];
    const row = (table[target] ??= {});
    if (diff > 0) row.cereales = (row.cereales ?? 0) + 1;
    else if ((row.cereales ?? 0) > 1) row.cereales = (row.cereales ?? 0) - 1;
    else if (!order.some((m) => (table[m]?.cereales ?? 0) > 1)) break;
  }
  return table;
}

/** Metas de la etapa sugeridas a partir de la anamnesis. La IA las mejorara; esto es la base sin IA. */
export function suggestStageGoals(blocks: Record<string, string> | undefined): string[] {
  const goals: string[] = [];
  const meals = mealsFrom(blocks?.["nutri.meals"]);
  if (!blocks?.["nutri.meals"] || !meals.includes("desayuno")) goals.push("No saltarse el desayuno.");
  goals.push("Establecer horarios regulares de comida, evitando pasar muchas horas sin comer.");
  goals.push("Incluir una fuente de proteína en cada comida principal.");
  goals.push("Consumir frutas y verduras todos los días.");
  const water = toNumber(blocks?.["nutri.water"]);
  if (water !== null && water < 6) goals.push("Llegar a 6 a 8 vasos de agua al día.");
  const sugary = blocks?.["nutri.sugaryDrinks"];
  if (sugary === "Casi diario" || sugary === "Diario") goals.push("Reemplazar bebidas y jugos azucarados por agua o versiones sin azúcar.");
  const fast = blocks?.["nutri.fastFood"];
  if (fast === "2 a 3 por semana" || fast === "Más de 3") goals.push("Bajar la comida rápida a una vez por semana como máximo.");
  const occ = blocks?.["nutri.occupation"];
  if (occ === "Estudia" || occ === "Estudia y trabaja") goals.push("Planificar las colaciones de los días de estudio.");
  return goals.slice(0, 6);
}

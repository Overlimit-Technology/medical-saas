import type { AttentionField } from "./attentionTypes";
import { summarizeFaceMap } from "./faceMap";
import { parseJsonList, parsePortions } from "./nutrition";
import { FOOD_GROUPS, MEAL_TIMES } from "./nutritionTypes";
import { summarizeOdontogram } from "./odontogram";

const numberFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

export const mealLabel = (key: string) => MEAL_TIMES.find((m) => m.key === key)?.label ?? key;

export function parseMeals(value: string): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Texto corto de un valor guardado, para el "antes", los resúmenes y la nota. */
export function displayValue(field: Pick<AttentionField, "kind" | "unit" | "max">, value: string): string {
  if (!value) return "";
  if (field.kind === "checklist" || field.kind === "chips") return parseJsonList(value).join(", ");
  if (field.kind === "mealtimes") {
    return Object.entries(parseMeals(value))
      .map(([k, t]) => `${mealLabel(k)} ${t}`)
      .join(" · ");
  }
  if (field.kind === "facemap") return summarizeFaceMap(value);
  if (field.kind === "odontogram") return summarizeOdontogram(value);
  if (field.kind === "portions") {
    const table = parsePortions(value);
    return Object.entries(table)
      .map(([meal, row]) => {
        const parts = FOOD_GROUPS.filter((g) => (row?.[g.key] ?? 0) > 0).map((g) => `${row![g.key]} ${g.label.toLowerCase()}`);
        return parts.length ? `${mealLabel(meal)}: ${parts.join(", ")}` : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (field.kind === "checkbox") return value === "true" ? "Sí" : "No";
  if (field.kind === "number" || field.kind === "scale") {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? `${numberFormat.format(n)}${field.unit ? ` ${field.unit}` : field.kind === "scale" ? `/${field.max ?? 10}` : ""}` : value;
  }
  if (field.kind === "date") {
    const d = new Date(`${value}T12:00:00`);
    return Number.isNaN(d.valueOf()) ? value : d.toLocaleDateString("es-CL", { dateStyle: "medium" });
  }
  return value;
}

const DAY = 86_400_000;

/** Semanas de embarazo y fecha probable de parto (280 días) desde la última regla. Null si la fecha no calza con un embarazo. */
export function gestation(lastPeriod: string, today: Date = new Date()): { weeks: number; days: number; due: string } | null {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(lastPeriod) ? Date.parse(`${lastPeriod}T00:00:00Z`) : NaN;
  const passed = Math.floor((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - start) / DAY);
  if (!(passed >= 0 && passed <= 44 * 7)) return null;
  return { weeks: Math.floor(passed / 7), days: passed % 7, due: new Date(start + 280 * DAY).toISOString().slice(0, 10) };
}

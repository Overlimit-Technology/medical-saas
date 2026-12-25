import type { ConsultationVitalKey } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_VITALS } from "@/domain/consultations/entities/ConsultationCodes";
import { vitalNumber } from "@/lib/clinical/vitals";

// QA sesión 10: hora de Chile y en 24 h, como el resto de la app.
const dateFormatter = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
const dateTimeFormatter = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
  timeZone: "America/Santiago",
});
const timeFormatter = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
const dayFormatter = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Santiago" });
const longDayFormatter = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" });

export function formatDate(value: string | Date) {
  return dateFormatter.format(typeof value === "string" ? new Date(value) : value);
}

export function formatDateTime(value: string | Date) {
  return dateTimeFormatter.format(typeof value === "string" ? new Date(value) : value);
}

export function formatTime(value: string | Date) {
  return timeFormatter.format(typeof value === "string" ? new Date(value) : value);
}

/** «jue 7 ene», para listas de fechas cercanas. */
export function formatDay(value: string | Date) {
  return dayFormatter.format(typeof value === "string" ? new Date(value) : value).replace(",", "");
}

/** «Jueves 7 de enero». */
export function formatLongDay(value: string | Date) {
  const text = longDayFormatter.format(typeof value === "string" ? new Date(value) : value).replace(",", "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "hace 3 días", "hace 2 meses". Para la linea de tiempo del paciente. */
export function formatRelative(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);

  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  if (days < 30) return `hace ${days} días`;

  const months = Math.floor(days / 30);
  if (months < 12) return `hace ${months} ${months === 1 ? "mes" : "meses"}`;

  const years = Math.floor(months / 12);
  return `hace ${years} ${years === 1 ? "año" : "años"}`;
}

/** Cronometro de la consulta en formato mm:ss / h:mm:ss. */
export function formatElapsed(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");

  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

export type VitalFlag = "empty" | "normal" | "low" | "high" | "invalid";

/** Clasifica una medicion contra su rango de referencia. Marca, no bloquea. */
export function evaluateVital(key: ConsultationVitalKey, raw: string | undefined): VitalFlag {
  const value = vitalNumber(raw);
  if (value === null) return raw?.trim() ? "invalid" : "empty";

  const meta = CONSULTATION_VITALS[key];
  if (value < meta.min || value > meta.max) return "invalid";
  if (meta.normalMin !== null && value < meta.normalMin) return "low";
  if (meta.normalMax !== null && value > meta.normalMax) return "high";

  return "normal";
}

export type BmiResult = {
  value: number;
  label: string;
  /** Clave de color; la UI decide el hex. */
  tone: "low" | "normal" | "warn" | "high";
};

/** IMC a partir de peso (kg) y talla (cm). Categorias OMS para adultos. */
export function computeBmi(weightRaw?: string, heightRaw?: string): BmiResult | null {
  const weight = vitalNumber(weightRaw);
  const heightCm = vitalNumber(heightRaw);
  // Con un peso o una talla imposibles no se calcula nada: primero se corrigen.
  if (weight === null || heightCm === null || evaluateVital("weight", weightRaw) === "invalid" || evaluateVital("height", heightRaw) === "invalid") return null;

  const heightM = heightCm / 100;
  const value = Number((weight / (heightM * heightM)).toFixed(1));
  if (!Number.isFinite(value) || value <= 0 || value > 100) return null;

  if (value < 18.5) return { value, label: "Bajo peso", tone: "low" };
  if (value < 25) return { value, label: "Normal", tone: "normal" };
  if (value < 30) return { value, label: "Sobrepeso", tone: "warn" };
  return { value, label: "Obesidad", tone: "high" };
}

/** Variacion respecto de la ultima medicion conocida. */
export function vitalDelta(key: ConsultationVitalKey, raw: string | undefined, previous?: number) {
  const value = vitalNumber(raw);
  if (value === null || previous === undefined || evaluateVital(key, raw) === "invalid") return null;

  const diff = Number((value - previous).toFixed(CONSULTATION_VITALS[key].decimals));
  if (diff === 0) return { diff, label: "igual", direction: "flat" as const };

  return {
    diff,
    label: `${diff > 0 ? "+" : ""}${diff}`,
    direction: diff > 0 ? ("up" as const) : ("down" as const),
  };
}

export function hasText(value: string | undefined) {
  return Boolean(value && value.trim());
}

export function minutesBetween(start: string, end: string) {
  const diff = new Date(end).getTime() - new Date(start).getTime();
  return Math.max(5, Math.round(diff / 60000));
}

const vitalText = (key: ConsultationVitalKey, value: string | number) => {
  const { unit } = CONSULTATION_VITALS[key];
  const number = String(value).trim().replace(".", ",");
  return key === "painScale" ? `${number} de 10` : `${number}${unit === "%" ? "" : " "}${unit === "C" ? "°C" : unit}`;
};

/** Medidas para leer: nombres de todos los días y la presión como se dice, «114/76». */
export function vitalRows(values: Partial<Record<ConsultationVitalKey, string | number | undefined>>) {
  const has = (key: ConsultationVitalKey) => String(values[key] ?? "").trim() !== "";
  const together = has("systolicBp") && has("diastolicBp");
  return (Object.keys(CONSULTATION_VITALS) as ConsultationVitalKey[])
    .filter((key) => has(key) && !(together && key === "diastolicBp"))
    .map((key) =>
      together && key === "systolicBp"
        ? { key, name: "Presión", text: vitalText("diastolicBp", `${String(values.systolicBp).trim()}/${String(values.diastolicBp).trim()}`) }
        : { key, name: CONSULTATION_VITALS[key].shortLabel, text: vitalText(key, values[key]!) },
    );
}

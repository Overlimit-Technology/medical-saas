// Etiquetas y formatos compartidos de las pantallas de gestion (clientes, cobranza, consumo de IA).
import type {
  AiQuotaRule,
  ChargeStatus,
  ClientStatus,
  PaymentMethod,
  SuspensionReason,
} from "@/server/super-admin/gestion/dto";
import { AI_FEATURE_LABELS, aiFeatureLabel } from "@/server/ai/featureKeys";
import { formatPeriodLabel } from "@/server/super-admin/gestion/billingCalc";

export { AI_FEATURE_LABELS, aiFeatureLabel };

export type Tone = "teal" | "cyan" | "emerald" | "amber" | "violet" | "rose" | "slate";

export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  ACTIVO: "Activo",
  EN_PRUEBA: "En prueba",
  PAGO_VENCIDO: "Pago vencido",
  SUSPENDIDO: "Suspendido",
};

export const CLIENT_STATUS_TONE: Record<ClientStatus, Tone> = {
  ACTIVO: "emerald",
  EN_PRUEBA: "cyan",
  PAGO_VENCIDO: "amber",
  SUSPENDIDO: "rose",
};

/** Filtros del listado de clientes (?estado=) en el orden de los chips. */
export const CLIENT_FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "activo", label: "Activos" },
  { key: "prueba", label: "En prueba" },
  { key: "vencido", label: "Pago vencido" },
  { key: "suspendido", label: "Suspendidos" },
] as const;
export type ClientFilter = (typeof CLIENT_FILTERS)[number]["key"];

export function isClientFilter(value: string | null | undefined): value is ClientFilter {
  return CLIENT_FILTERS.some((f) => f.key === value);
}

/** Pestanas de la ficha del cliente (?tab=). */
export const CLIENT_TABS = [
  { key: "resumen", label: "Resumen" },
  { key: "pagos", label: "Pagos" },
  { key: "ia", label: "Consumo de IA" },
  { key: "usuarios", label: "Usuarios" },
  { key: "modulos", label: "Módulos" },
  { key: "actividad", label: "Actividad" },
] as const;
export type ClientTab = (typeof CLIENT_TABS)[number]["key"];

export function isClientTab(value: string | null | undefined): value is ClientTab {
  return CLIENT_TABS.some((t) => t.key === value);
}

/** Filtros de Cobranza (?filtro=) en el orden de los chips. */
export const BILLING_FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "vencidos", label: "Vencidos" },
  { key: "proximos", label: "Próximos 7 días" },
  { key: "pagados", label: "Pagados" },
] as const;
export type BillingFilter = (typeof BILLING_FILTERS)[number]["key"];

export function isBillingFilter(value: string | null | undefined): value is BillingFilter {
  return BILLING_FILTERS.some((f) => f.key === value);
}

export const CHARGE_STATUS_LABEL: Record<ChargeStatus, string> = {
  PENDING: "Pendiente",
  PAID: "Pagado",
  OVERDUE: "Vencido",
  VOID: "Anulado",
};

export const CHARGE_STATUS_TONE: Record<ChargeStatus, Tone> = {
  PENDING: "slate",
  PAID: "emerald",
  OVERDUE: "amber",
  VOID: "slate",
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
  CASH: "Efectivo",
  OTHER: "Otro",
};

export const PAYMENT_METHOD_OPTIONS = (Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((value) => ({
  value,
  label: PAYMENT_METHOD_LABEL[value],
}));

export const SUSPENSION_REASON_LABEL: Record<SuspensionReason, string> = {
  FALTA_PAGO: "Falta de pago",
  SOLICITUD_CLIENTE: "A solicitud del cliente",
  USO_INDEBIDO: "Uso indebido de la plataforma",
  OTRO: "Otro motivo",
};

export const AI_RULE_LABEL: Record<AiQuotaRule, string> = {
  AVISAR: "Avisar",
  PAUSAR: "Pausar",
  COBRAR_EXCESO: "Cobrar exceso",
};

export const AI_RULE_HELP: Record<AiQuotaRule, string> = {
  AVISAR: "Solo avisa al llegar a la cuota; la IA sigue funcionando.",
  PAUSAR: "Al llegar al 100 % la IA se pausa hasta el próximo ciclo o hasta ampliar la cuota.",
  COBRAR_EXCESO: "La IA sigue funcionando y el exceso queda marcado (no se cobra nada automáticamente).",
};

export const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Administrador",
  DOCTOR: "Doctor",
  SECRETARY: "Secretaría",
};

export const USER_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Activo",
  SUSPENDED: "Suspendido",
  PENDING: "Pendiente",
};

export const EMAIL_STATUS_TEXT: Record<string, string> = {
  ENVIADO: "Correo enviado.",
  SIMULADO: "Correo simulado: en este entorno no se envían correos reales.",
  FALLIDO: "No se pudo enviar el correo.",
};

/** Tokens en formato corto: 950, 12,5 mil, 2,9 M. */
export function formatTokens(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const abs = Math.abs(value);
  const fmt = (n: number, digits: number) =>
    new Intl.NumberFormat("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(n);
  if (abs >= 1_000_000) return `${fmt(value / 1_000_000, abs >= 10_000_000 ? 0 : 1)} M`;
  if (abs >= 1_000) return `${fmt(value / 1_000, abs >= 100_000 ? 0 : 1)} mil`;
  return fmt(value, 0);
}

/** Costo estimado en dolares ("US$ 7,40") o "—" si no hay precio configurado. */
export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `US$ ${new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`;
}

/** Porcentaje de la API (0..100) como texto entero. */
export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value)} %`;
}

/** "nov 2026" para un periodo AAAA-MM. */
export const periodLabel = formatPeriodLabel;

const CL_TZ = "America/Santiago";

function chileParts(value: string, withTime: boolean) {
  const parts = new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    timeZone: CL_TZ,
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: get("day"), month: get("month").replace(".", ""), year: get("year"), hour: get("hour"), minute: get("minute") };
}

/** Fecha corta en hora de Chile ("10 dic 2026" o "10 dic"). */
export function chileDate(value: string | null | undefined, withYear = true): string {
  if (!value) return "—";
  const p = chileParts(value, false);
  return withYear ? `${p.day} ${p.month} ${p.year}` : `${p.day} ${p.month}`;
}

/** Fecha y hora en hora de Chile ("24 nov 2026, 09:14"). */
export function chileDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const p = chileParts(value, true);
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

/** Fecha AAAA-MM-DD y periodo AAAA-MM de hoy en hora de Chile. */
export function chileToday(now = new Date()): { date: string; period: string } {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: CL_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return { date, period: date.slice(0, 7) };
}

export function shiftPeriod(period: string, delta: number): string {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Tono de la barra de consumo de IA segun el porcentaje usado (0..100). */
export function aiBarTone(pct: number | null | undefined, warn = 80): Tone {
  if (pct === null || pct === undefined) return "slate";
  if (pct >= 95) return "rose";
  if (pct >= warn) return "amber";
  return "teal";
}

/** Iniciales para el avatar de la cabecera ("Centro Medico" -> "CM"). */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  return parts
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

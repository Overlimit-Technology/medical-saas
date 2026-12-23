/**
 * Rediseño fase 5 · Insumos sin que nadie los vigile: conteo mensual, días que alcanzan y pedido sugerido (reglas puras).
 * Los del día a día bajan solo con el conteo; los controlados se descuentan por atención.
 */
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { daysLeft } from "@/lib/dashboard/operationMetrics";
import { stockLevel } from "@/lib/inventory/inventory";

export type Tracking = "DAILY" | "CONTROLLED";
export const TRACKING_LABEL: Record<Tracking, string> = { DAILY: "Del día a día", CONTROLLED: "Controlado" };
export const TRACKING_HELP: Record<Tracking, string> = {
  DAILY: "Guantes, alcohol, gasa. Nadie anota cada uso: se cuenta una vez al mes.",
  CONTROLLED: "Lo caro o delicado, como el material de una infiltración. Se descuenta en cada atención.",
};

/** Con esto o menos por delante, se avisa. */
export const LOW_DAYS = 7;
/** El pedido cubre hasta el próximo mes más una semana de margen. */
export const ORDER_DAYS = 37;
/** Sin resolver después de estos días, el aviso llega también a Administración. */
export const ESCALATE_DAYS = 3;

export type SupplyState = { level: "ok" | "low" | "out"; days: number | null; text: string };

const unitLabel = (n: number, unit: string) => `${n.toLocaleString("es-CL")} ${unit}${n === 1 || unit === "ml" || unit === "g" ? "" : unit.endsWith("d") ? "es" : "s"}`;

/** Cómo está un insumo: por días si ya hay consumo; si no, por su mínimo. */
export function supplyState(p: { total: number; minStock: number; used: number; createdAt: Date }, now: Date): SupplyState {
  const days = daysLeft(p.total, p.used, p.createdAt, now);
  const byMin = stockLevel(p.total, p.minStock);
  if (byMin === "out") return { level: "out", days: 0, text: "No queda nada" };
  if (days !== null) {
    const text = days < 1 ? "Se acaba hoy" : `Queda para ${days === 1 ? "1 día" : `unos ${days.toLocaleString("es-CL")} días`}`;
    return { level: days <= LOW_DAYS || byMin === "low" ? "low" : "ok", days, text };
  }
  return { level: byMin, days: null, text: byMin === "low" ? "Llegó al mínimo" : p.minStock ? "Sobre el mínimo" : "Sin mínimo definido" };
}

/** Cuánto pedir: lo que falta para llegar al próximo mes con una semana de margen, menos lo que ya viene en camino. */
export function suggestedOrder(p: { total: number; minStock: number; used: number; createdAt: Date; coming: number; reported: boolean }, now: Date): number {
  const days = daysLeft(p.total, p.used, p.createdAt, now);
  let target: number;
  if (days !== null) {
    const seen = Math.min(90, Math.max(1, Math.floor((now.getTime() - p.createdAt.getTime()) / 86_400_000)));
    target = Math.ceil((p.used / seen) * ORDER_DAYS);
  } else {
    // Primer mes: todavía no se sabe cuánto se gasta. Se repone hasta el doble del mínimo.
    const low = stockLevel(p.total, p.minStock) !== "ok" || p.reported;
    target = low ? Math.max(1, p.minStock * 2) : 0;
  }
  // Si alguien avisó que se acaba, se pide al menos uno aunque la cuenta diga que alcanza.
  return Math.max(p.reported && p.coming === 0 ? 1 : 0, Math.max(target, days !== null ? p.minStock : 0) - p.total - p.coming, 0);
}

/** Lo que se gastó desde el conteo anterior. Si sobró, no hubo consumo: alguien no registró una compra. */
export const usedInCount = (l: { expected: number; counted: number }) => Math.max(0, l.expected - l.counted);

export const countMonth = (now: Date) => chileDateString(now).slice(0, 7);
/** El conteo toca desde el día elegido del mes. */
export const countIsDue = (now: Date, day: number) => Number(chileDateString(now).slice(8)) >= Math.min(28, Math.max(1, day));

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
export const escalationDay = (openedAt: Date) => addDaysToDateString(chileDateString(openedAt), ESCALATE_DAYS);

export type OrderLine = { name: string; unit: string; quantity: number };
/** Mensaje listo para WhatsApp o correo. Lo envía la persona, no Zensya. */
export function orderMessage(clinic: string, lines: OrderLine[]) {
  return [`Hola, somos ${clinic}. Queremos pedir:`, "", ...lines.map((l) => `• ${l.name}: ${unitLabel(l.quantity, l.unit)}`), "", "¿Nos confirman precio y fecha de entrega? Gracias."].join("\n");
}

// ---------------------------------------------------------------------------
// Lista para partir
// ---------------------------------------------------------------------------

export type StarterItem = { name: string; unit: string; minStock: number; tracking?: Tracking };
const S = (name: string, unit: string, minStock: number, tracking?: Tracking): StarterItem => ({ name, unit, minStock, tracking });
export const STARTER_LISTS: Array<{ key: string; label: string; items: StarterItem[] }> = [
  {
    key: "general",
    label: "Para cualquier clínica",
    items: [
      S("Guantes de nitrilo talla S", "caja", 2), S("Guantes de nitrilo talla M", "caja", 3), S("Guantes de nitrilo talla L", "caja", 2),
      S("Alcohol 70 %", "frasco", 2), S("Alcohol gel", "frasco", 2), S("Mascarillas", "caja", 2), S("Gasa", "caja", 2), S("Algodón", "rollo", 1),
      S("Sabanilla para camilla", "rollo", 3), S("Desinfectante de superficies", "frasco", 2), S("Toalla de papel", "rollo", 4),
    ],
  },
  { key: "kine", label: "Kinesiología", items: [S("Gel conductor", "frasco", 2), S("Cinta kinesiológica", "rollo", 3), S("Tela adhesiva", "rollo", 3), S("Electrodos adhesivos", "sobre", 4), S("Crema para masaje", "frasco", 2), S("Agujas de punción seca", "caja", 1)] },
  { key: "dental", label: "Dental", items: [S("Eyectores", "caja", 2), S("Baberos desechables", "caja", 2), S("Rollos de algodón dental", "caja", 2), S("Vasos desechables", "caja", 1), S("Anestesia dental", "caja", 1, "CONTROLLED"), S("Agujas dentales", "caja", 1)] },
  { key: "estetica", label: "Estética e infiltraciones", items: [S("Jeringas 1 ml", "caja", 1), S("Agujas 30G", "caja", 1), S("Clorhexidina", "frasco", 1), S("Crema anestésica", "frasco", 1), S("Ácido hialurónico", "jeringa", 2, "CONTROLLED"), S("Toxina botulínica", "frasco", 1, "CONTROLLED"), S("Set de infiltración", "unidad", 2, "CONTROLLED")] },
];

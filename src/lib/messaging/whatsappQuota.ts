import { chileDateString } from "@/lib/chileTime";
import { PLANS, WHATSAPP_EXTRA_MESSAGE_CLP, normalizePlanKey, type PlanKey } from "@/lib/plans/catalog";

/**
 * 2.4 · Cupo mensual de WhatsApp (reglas puras).
 * - Cupo por plan: Esencial 100, Consulta 300, Plus 1.000, Total 2.000 mensajes al mes.
 * - Cuenta todo lo que Meta cobra: avisos automaticos y envios de la bandeja, tambien dentro de la ventana de 24 h.
 * - El mes es el calendario de Chile («2026-12»); al cambiar de mes el contador parte de cero.
 * - Sobre el cupo: con «cobro por mensaje extra» se sigue enviando y cada mensaje suma $35 + IVA a la proxima cuota;
 *   sin el, se deja de enviar por WhatsApp (los avisos salen por correo y la bandeja avisa antes de enviar).
 */
export function quotaPeriod(date: Date = new Date()): string {
  return chileDateString(date).slice(0, 7);
}

/** Mes anterior a un periodo «AAAA-MM» (para cobrar el exceso del mes pasado). */
export function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function includedMessages(planKey: PlanKey | string | null | undefined): number {
  const key = normalizePlanKey(planKey) ?? "total";
  return PLANS[key].whatsappIncluded;
}

export type QuotaFacts = { sent: number; included: number; overageEnabled: boolean };

/** ¿Se puede enviar uno mas? `extra` = este mensaje queda sobre el cupo (se cobra). */
export function quotaDecision(f: QuotaFacts): { allowed: boolean; extra: boolean } {
  const within = f.sent < f.included;
  return { allowed: within || f.overageEnabled, extra: !within };
}

export const overageCount = (sent: number, included: number) => Math.max(0, sent - included);
/** Cargo neto (sin IVA) del exceso. */
export const overageChargeClp = (count: number) => Math.max(0, count) * WHATSAPP_EXTRA_MESSAGE_CLP;

/** Umbrales (80 y 100 %) que se cruzan al pasar de `before` a `after` mensajes. */
export function crossedThresholds(before: number, after: number, included: number): Array<80 | 100> {
  if (included <= 0) return [];
  const out: Array<80 | 100> = [];
  const at80 = Math.ceil(included * 0.8);
  if (before < at80 && after >= at80) out.push(80);
  if (before < included && after >= included) out.push(100);
  return out;
}

/** «187 de 300 mensajes este mes». */
export function usageLabel(sent: number, included: number): string {
  const f = (n: number) => n.toLocaleString("es-CL").replace(/,/g, ".");
  return `${f(sent)} de ${f(included)} mensajes este mes`;
}

export const QUOTA_REACHED_MESSAGE =
  "Se llegó al cupo de mensajes de WhatsApp de este mes y el cobro por mensaje extra está desactivado. Actívalo en Configuración › Plan para seguir enviando.";

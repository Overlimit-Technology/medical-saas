/**
 * 3.5 · Cobro de la suscripción a las clínicas: reglas puras (sin base de datos).
 * Montos en CLP netos; el IVA (19 %) se suma al final. El catálogo de planes (src/lib/plans/catalog.ts) manda.
 */
import { IVA_RATE, PLANS, normalizePlanKey, type PlanKey } from "@/lib/plans/catalog";

export type FeeLine = { kind: "PLAN" | "ENTRY" | "EXTRA_PROFESSIONALS" | "CHANNEL" | "WHATSAPP_OVERAGE" | "PRORATION"; label: string; netClp: number };
export type Fee = { lines: FeeLine[]; net: number; iva: number; total: number };

const fmt = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
export const ivaOf = (net: number) => Math.round(net * IVA_RATE);
export const withIva = (lines: FeeLine[]): Fee => {
  const net = lines.reduce((a, l) => a + l.netClp, 0);
  const iva = ivaOf(net);
  return { lines, net, iva, total: net + iva };
};

/** Profesionales cobrados aparte: solo en Esencial, por sobre el incluido. */
export function extraProfessionals(planKey: PlanKey, professionals: number): number {
  const plan = PLANS[planKey];
  if (plan.extraProfessionalClp === null) return 0;
  const included = plan.limits.professionalsIncluded ?? 0;
  return Math.max(0, professionals - included);
}

export type FeeInput = {
  planKey: PlanKey | string;
  professionals: number;
  /** Canales con costo conectados (Instagram o Messenger en Esencial y Consulta). */
  paidChannels: Array<{ label: string; feeClp: number }>;
  /** Mensajes de WhatsApp sobre el cupo del mes anterior (ya con «cobro por mensaje extra»). */
  whatsappOverage: { count: number; unitClp: number; period: string } | null;
  /** Primer mes de una clínica nueva a precio de entrada (por ejemplo $990). */
  entryPriceClp?: number | null;
};

/** Composición de la cuota mensual, desglosada. */
export function composeFee(input: FeeInput): Fee {
  const key = normalizePlanKey(input.planKey) ?? "consulta";
  const plan = PLANS[key];
  if (input.entryPriceClp !== null && input.entryPriceClp !== undefined && input.entryPriceClp >= 0) {
    // Mes de entrada: un solo cargo por todo el mes (los extras parten el mes siguiente).
    return withIva([{ kind: "ENTRY", label: `Plan ${plan.name} · primer mes de entrada`, netClp: input.entryPriceClp }]);
  }
  const lines: FeeLine[] = [{ kind: "PLAN", label: `Plan ${plan.name}`, netClp: plan.priceClp }];
  const extra = extraProfessionals(key, input.professionals);
  if (extra > 0 && plan.extraProfessionalClp) lines.push({ kind: "EXTRA_PROFESSIONALS", label: `${extra} profesional${extra === 1 ? "" : "es"} adicional${extra === 1 ? "" : "es"} × ${fmt(plan.extraProfessionalClp)}`, netClp: extra * plan.extraProfessionalClp });
  for (const c of input.paidChannels) if (c.feeClp > 0) lines.push({ kind: "CHANNEL", label: c.label, netClp: c.feeClp });
  const o = input.whatsappOverage;
  if (o && o.count > 0) lines.push({ kind: "WHATSAPP_OVERAGE", label: `${o.count.toLocaleString("es-CL")} mensajes de WhatsApp sobre el cupo (${o.period}) × ${fmt(o.unitClp)}`, netClp: o.count * o.unitClp });
  return withIva(lines);
}

// ---------------------------------------------------------------------------
// Períodos y vencimientos (hora de Chile)
// ---------------------------------------------------------------------------

export const nextPeriod = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** Día de cobro válido (1 a 28, para que exista en todos los meses). */
export const billingDayOf = (value: number | null | undefined, fallbackDate?: Date) => {
  const raw = value ?? (fallbackDate ? Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", day: "2-digit" }).format(fallbackDate)) : 1);
  return Math.min(28, Math.max(1, Math.round(raw)));
};

/** «YYYY-MM-DD» del vencimiento de un período. */
export const dueDayOf = (period: string, billingDay: number) => `${period}-${String(billingDayOf(billingDay)).padStart(2, "0")}`;

export const prevPeriod = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/** Período de cobro en curso: desde el último vencimiento (incluido) hasta el próximo. */
export function billingWindow(today: string, billingDay: number): { start: string; end: string } {
  const period = today.slice(0, 7);
  const thisDue = dueDayOf(period, billingDay);
  if (today >= thisDue) return { start: thisDue, end: dueDayOf(nextPeriod(period), billingDay) };
  return { start: dueDayOf(prevPeriod(period), billingDay), end: thisDue };
}

/** Plan que se cobra en un período: una baja pendiente rige desde `pendingFrom`. */
export function effectivePlanKey(sub: { planKey: string | null; pendingPlanKey: string | null; pendingFrom: string | null } | null, period: string): PlanKey {
  const current = normalizePlanKey(sub?.planKey) ?? "total";
  const pending = normalizePlanKey(sub?.pendingPlanKey);
  if (pending && sub?.pendingFrom && sub.pendingFrom <= period) return pending;
  return current;
}

/** Días completos entre dos fechas «YYYY-MM-DD» (b - a). */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Cambio de plan
// ---------------------------------------------------------------------------

/**
 * Subir de plan: se aplica de inmediato y se cobra la diferencia proporcional a los días que faltan del período
 * (período = desde el vencimiento actual hasta el siguiente). Bajar: desde el próximo período, sin cobro.
 */
export function planChange(input: { from: PlanKey | string; to: PlanKey | string; today: string; periodStart: string; periodEnd: string }): { kind: "UPGRADE" | "DOWNGRADE" | "SAME"; prorationNet: number; daysLeft: number; daysTotal: number } {
  const from = PLANS[normalizePlanKey(input.from) ?? "consulta"];
  const to = PLANS[normalizePlanKey(input.to) ?? "consulta"];
  if (from.key === to.key) return { kind: "SAME", prorationNet: 0, daysLeft: 0, daysTotal: 0 };
  const daysTotal = Math.max(1, daysBetween(input.periodStart, input.periodEnd));
  const daysLeft = Math.min(daysTotal, Math.max(0, daysBetween(input.today, input.periodEnd)));
  if (to.priceClp <= from.priceClp) return { kind: "DOWNGRADE", prorationNet: 0, daysLeft, daysTotal };
  return { kind: "UPGRADE", prorationNet: Math.round(((to.priceClp - from.priceClp) * daysLeft) / daysTotal), daysLeft, daysTotal };
}

/** Esencial admite hasta 5 profesionales: con más, no se puede bajar a Esencial. */
export function canMoveTo(planKey: PlanKey | string, professionals: number): { ok: true } | { ok: false; reason: string } {
  const plan = PLANS[normalizePlanKey(planKey) ?? "consulta"];
  const max = plan.limits.professionalsMax;
  if (max !== null && professionals > max) return { ok: false, reason: `${plan.name} admite hasta ${max} profesionales y tienes ${professionals}.${plan.key === "esencial" ? " Pásate a Consulta." : ""}` };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Morosidad
// ---------------------------------------------------------------------------

/** Recordatorios: el día del cobro, a los 3 y a los 6 días. A los 7 días la cuenta queda en solo lectura. */
export const REMINDER_DAYS = [0, 3, 6] as const;
export const READ_ONLY_AFTER_DAYS = 7;

export type DunningCharge = { status: string; dueDay: string; reminderCount: number };

/** Qué toca hoy con un cobro impago: recordatorio N (0, 1, 2), bloquear, o nada. */
export function dunningStep(c: DunningCharge, today: string): { remind: number | null; lock: boolean; daysOverdue: number } {
  if (c.status === "PAID" || c.status === "VOID") return { remind: null, lock: false, daysOverdue: 0 };
  const days = daysBetween(c.dueDay, today);
  if (days < 0) return { remind: null, lock: false, daysOverdue: 0 };
  // El recordatorio que corresponde es el último umbral cruzado que aún no se envió (si el cron no corrió un día, se pone al día con uno).
  let due: number | null = null;
  REMINDER_DAYS.forEach((d, i) => {
    if (days >= d && c.reminderCount <= i) due = i;
  });
  return { remind: due, lock: days >= READ_ONLY_AFTER_DAYS, daysOverdue: days };
}

/** Ruta y método que siguen permitidos en solo lectura: leer todo (incluidas las fichas) y pagar. */
export function allowedWhileReadOnly(method: string, path: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  // Pagar o cambiar la tarjeta, iniciar y cerrar sesión, cambiar de sede y marcar avisos como leídos.
  return [/^\/api\/billing\//, /^\/api\/auth\//, /^\/api\/clinics\/(select|clear|my)(\/|$)/, /^\/api\/internal-alerts(\/|$)/].some((re) => re.test(path));
}

// ---------------------------------------------------------------------------
// UF (preparado): la cuota se puede expresar en UF y se cobra en CLP al valor del día.
// ---------------------------------------------------------------------------

export function clpFromUf(uf: number, ufValueClp: number): number {
  if (!(uf > 0) || !(ufValueClp > 0)) return 0;
  return Math.round(uf * ufValueClp);
}

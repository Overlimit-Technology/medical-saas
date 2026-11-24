// Reglas puras de los cobros de suscripcion (la clinica le paga a Zensya). Sin base de datos.
// Periodos "YYYY-MM" y vencimientos en hora de Chile (docs/SUPERADMIN-GESTION.md, seccion 3.2).
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import type { ChargeStatus } from "./dto";

const DAY_MS = 86_400_000;
export const REMINDER_WINDOW_MS = DAY_MS;
export const MAX_PAYMENT_AMOUNT = 100_000_000;

/** "nov 2026" para un periodo AAAA-MM (mismo formato en pantallas, correos y registro de actividad). */
export function formatPeriodLabel(period: string | null | undefined): string {
  if (!period) return "—";
  const [y, m] = period.split("-").map(Number);
  if (!y || !m) return period;
  const label = new Intl.DateTimeFormat("es-CL", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 15))
  );
  return label.replace(".", "");
}

export function clampBillingDay(day: number): number {
  if (!Number.isFinite(day)) return 1;
  return Math.min(28, Math.max(1, Math.trunc(day)));
}

/** Dia de cobro a partir de una fecha (dia local de Chile, acotado a 28). */
export function billingDayFromDate(date: Date): number {
  return clampBillingDay(Number(chileDateString(date).slice(8, 10)));
}

export function periodOf(date: Date): string {
  return chileDateString(date).slice(0, 7);
}

export function isValidPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function shiftPeriod(period: string, months: number): string {
  const [y, m] = period.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${`${month}`.padStart(2, "0")}`;
}

/** Inicio del mes (00:00 hora de Chile) como instante UTC. */
export function periodStart(period: string): Date {
  return chileLocalToDate(`${period}-01`, "00:00");
}

/** Vencimiento de un periodo: dia de cobro a las 12:00 hora de Chile. */
export function dueDateFor(period: string, billingDay: number): Date {
  const day = `${clampBillingDay(billingDay)}`.padStart(2, "0");
  return chileLocalToDate(`${period}-${day}`, "12:00");
}

/** Dia de cobro efectivo: el guardado; si no hay, el del inicio de la suscripcion; si no, el 1. */
export function effectiveBillingDay(clinic: { billingDay: number | null; subscriptionStartedAt: Date | null }): number {
  if (clinic.billingDay) return clampBillingDay(clinic.billingDay);
  if (clinic.subscriptionStartedAt) return billingDayFromDate(clinic.subscriptionStartedAt);
  return 1;
}

export type ChargeableClinic = {
  id: string;
  isActive: boolean;
  billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
  monthlyPrice: number | null;
  planName: string | null;
  billingDay: number | null;
  subscriptionStartedAt: Date | null;
};

export type ChargeToCreate = {
  clinicId: string;
  period: string;
  planName: string | null;
  amount: number;
  dueDate: Date;
};

/** Periodos que genera syncCharges: el actual y el siguiente. */
export function generationPeriods(now: Date): string[] {
  const current = periodOf(now);
  return [current, shiftPeriod(current, 1)];
}

export function clinicGeneratesCharge(clinic: ChargeableClinic, period: string): boolean {
  if (!clinic.isActive) return false;
  if (clinic.billingStatus !== "ACTIVE" && clinic.billingStatus !== "PAST_DUE") return false;
  if (!clinic.monthlyPrice || clinic.monthlyPrice <= 0) return false;
  const due = dueDateFor(period, effectiveBillingDay(clinic));
  // Se compara por dia de Chile, no por hora: quien empieza a pagar hoy (alta ACTIVE o prueba convertida, con dia de
  // cobro = hoy) tiene su primer cobro con vencimiento hoy, aunque la conversion ocurra despues de las 12:00.
  if (clinic.subscriptionStartedAt && chileDateString(clinic.subscriptionStartedAt) > chileDateString(due)) return false;
  return true;
}

/**
 * Plan de generacion idempotente: los cobros que faltan para los periodos dados.
 * `existing` son las claves "clinicId:period" que ya existen (de cualquier estado, tambien anulados).
 */
export function planChargeGeneration(
  clinics: ChargeableClinic[],
  periods: string[],
  existing: Set<string>
): ChargeToCreate[] {
  const out: ChargeToCreate[] = [];
  for (const period of periods) {
    for (const clinic of clinics) {
      if (!clinicGeneratesCharge(clinic, period)) continue;
      if (existing.has(`${clinic.id}:${period}`)) continue;
      out.push({
        clinicId: clinic.id,
        period,
        planName: clinic.planName,
        amount: Math.round(clinic.monthlyPrice ?? 0),
        dueDate: dueDateFor(period, effectiveBillingDay(clinic)),
      });
    }
  }
  return out;
}

/** Un cobro pendiente pasa a vencido cuando su dia de vencimiento (Chile) ya paso. */
export function isPastDue(dueDate: Date, now: Date): boolean {
  return chileDateString(dueDate) < chileDateString(now);
}

export function shouldMarkOverdue(charge: { status: ChargeStatus; dueDate: Date }, now: Date): boolean {
  return charge.status === "PENDING" && isPastDue(charge.dueDate, now);
}

/** Dias de atraso (por dia calendario de Chile). null si no esta atrasado. */
export function daysOverdue(dueDate: Date, now: Date): number | null {
  const due = chileDateString(dueDate);
  const today = chileDateString(now);
  if (due >= today) return null;
  const a = Date.UTC(Number(due.slice(0, 4)), Number(due.slice(5, 7)) - 1, Number(due.slice(8, 10)));
  const b = Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  return Math.round((b - a) / DAY_MS);
}

/** Transicion del estado comercial segun haya cobros vencidos. Nunca suspende. */
export function pastDueTransition(
  billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED",
  hasOverdue: boolean
): "PAST_DUE" | "ACTIVE" | null {
  if (billingStatus === "ACTIVE" && hasOverdue) return "PAST_DUE";
  if (billingStatus === "PAST_DUE" && !hasOverdue) return "ACTIVE";
  return null;
}

export type PaymentApplication =
  | { ok: true; paidTotal: number; status: ChargeStatus; fullyPaid: boolean; remaining: number }
  | { ok: false; error: string; status: number };

/**
 * Aplica un pago a un cobro. Pago parcial: el cobro conserva su estado.
 * Un cobro ya pagado o un monto mayor al saldo se rechazan (409), salvo `allowOverpayment` (con motivo en la nota,
 * que valida quien llama).
 */
export function applyPayment(
  charge: { amount: number; status: ChargeStatus },
  paidSoFar: number,
  paymentAmount: number,
  options: { allowOverpayment?: boolean } = {}
): PaymentApplication {
  if (charge.status === "VOID") return { ok: false, error: "El cobro esta anulado: no se le pueden registrar pagos.", status: 409 };
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) return { ok: false, error: "El monto debe ser mayor a 0.", status: 400 };
  if (paymentAmount > MAX_PAYMENT_AMOUNT) return { ok: false, error: "El monto supera el maximo permitido.", status: 400 };
  const balance = Math.max(0, charge.amount - paidSoFar);
  if (!options.allowOverpayment) {
    if (charge.status === "PAID" || balance === 0) {
      return { ok: false, error: "Este cobro ya esta pagado. Si de verdad es un pago adicional, marca sobrepago y explica el motivo en la nota.", status: 409 };
    }
    if (paymentAmount > balance) {
      return {
        ok: false,
        error: `El monto supera el saldo pendiente (${balance.toLocaleString("es-CL")}). Si de verdad pago de mas, marca sobrepago y explica el motivo en la nota.`,
        status: 409,
      };
    }
  }
  const paidTotal = paidSoFar + paymentAmount;
  const fullyPaid = paidTotal >= charge.amount;
  return {
    ok: true,
    paidTotal,
    fullyPaid,
    status: fullyPaid ? "PAID" : charge.status,
    remaining: Math.max(0, charge.amount - paidTotal),
  };
}

export function canVoidCharge(charge: { status: ChargeStatus }, paymentsCount: number): { ok: true } | { ok: false; error: string } {
  if (charge.status !== "PENDING" && charge.status !== "OVERDUE") {
    return { ok: false, error: "Solo se puede anular un cobro pendiente o vencido." };
  }
  if (paymentsCount > 0) return { ok: false, error: "El cobro tiene pagos registrados: no se puede anular." };
  return { ok: true };
}

export function canRemind(
  charge: { status: ChargeStatus; lastReminderAt: Date | null },
  now: Date
): { ok: true } | { ok: false; error: string } {
  if (charge.status !== "PENDING" && charge.status !== "OVERDUE") {
    return { ok: false, error: "Solo se recuerdan cobros pendientes o vencidos." };
  }
  if (charge.lastReminderAt && now.getTime() - charge.lastReminderAt.getTime() < REMINDER_WINDOW_MS) {
    return { ok: false, error: "Ya se envio un recordatorio de este cobro en las ultimas 24 horas." };
  }
  return { ok: true };
}

/**
 * Proximo vencimiento proyectado (hoy o despues) con el dia de cobro. Si se indica el ultimo periodo que ya tiene
 * cobro (en cualquier estado), se proyecta desde el periodo siguiente: un mes ya cobrado o pagado no se vuelve a mostrar.
 */
export function projectedNextDueDate(billingDay: number, now: Date, lastChargedPeriod: string | null = null): Date {
  const today = chileDateString(now);
  let period = periodOf(now);
  if (chileDateString(dueDateFor(period, billingDay)) < today) period = shiftPeriod(period, 1);
  if (lastChargedPeriod && isValidPeriod(lastChargedPeriod) && period <= lastChargedPeriod) {
    period = shiftPeriod(lastChargedPeriod, 1);
  }
  return dueDateFor(period, billingDay);
}

/** Lunes (YYYY-MM-DD, Chile) de la semana de una fecha. */
export function weekStartOf(date: Date): string {
  const day = chileDateString(date);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 domingo
  const back = weekday === 0 ? 6 : weekday - 1;
  return addDaysToDateString(day, -back);
}

/** Fecha "YYYY-MM-DD" del pago a las 12:00 de Chile; null si no existe (p. ej. 2026-02-31) o es futura. */
export function parsePaidAt(dateStr: string, now: Date): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return null;
  if (dateStr > chileDateString(now)) return null;
  const date = chileLocalToDate(dateStr, "12:00");
  return chileDateString(date) === dateStr ? date : null;
}

/** Rango de periodos en que se puede crear un cobro al registrar un pago: desde el mes de alta hasta 12 meses adelante. */
export function paymentPeriodRange(clinicCreatedAt: Date, now: Date): { min: string; max: string } {
  return { min: periodOf(clinicCreatedAt), max: shiftPeriod(periodOf(now), 12) };
}

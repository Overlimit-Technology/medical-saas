/**
 * GC02 · Pagos y gastos: estado de vencimiento y totales por mes y categoría. Sin base de datos.
 * Fechas en días de Chile (AAAA-MM-DD). Los gastos anulados no suman.
 */

export const EXPENSE_STATUSES = ["PENDING", "PAID", "VOIDED"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = { PENDING: "Por pagar", PAID: "Pagado", VOIDED: "Anulado" };

export const EXPENSE_METHODS = ["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"] as const;
export type ExpenseMethod = (typeof EXPENSE_METHODS)[number];
export const EXPENSE_METHOD_LABEL: Record<ExpenseMethod, string> = {
  CASH: "Efectivo",
  DEBIT: "Débito",
  CREDIT: "Crédito",
  TRANSFER: "Transferencia",
  OTHER: "Otro",
};

/** Días que faltan para el aviso de vencimiento (OP09). */
export const DUE_ALERT_DAYS = 3;
/** «Por vencer» en la lista de cuentas por pagar. */
export const DUE_SOON_DAYS = 7;

export type DueState = "overdue" | "today" | "soon" | "later";

const DAY_MS = 86_400_000;
/** Días entre dos fechas AAAA-MM-DD (b − a). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);
}

/** Estado de una cuenta por pagar según su vencimiento (null si no está pendiente o no tiene vencimiento). */
export function dueState(e: { status: string; dueDate: string | null }, today: string): DueState | null {
  if (e.status !== "PENDING" || !e.dueDate) return null;
  const d = daysBetween(today, e.dueDate);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  if (d <= DUE_SOON_DAYS) return "soon";
  return "later";
}

/** ¿Corresponde avisar del vencimiento? Pendiente, con vencimiento dentro de DUE_ALERT_DAYS (o vencido) y sin aviso previo. */
export function needsDueAlert(e: { status: string; dueDate: string | null; dueAlertAt: Date | string | null }, today: string) {
  return e.status === "PENDING" && Boolean(e.dueDate) && !e.dueAlertAt && daysBetween(today, e.dueDate!) <= DUE_ALERT_DAYS;
}

export const monthOf = (date: string) => date.slice(0, 7);

export type SummaryInput = { date: string; amount: number; status: string; category: string | null };
export type MonthRow = { month: string; paid: number; pending: number; total: number; count: number };
export type Summary = {
  months: MonthRow[];
  categories: Array<{ name: string; total: number }>;
  /** Mes × categoría: cells[month][category] = total. */
  cells: Record<string, Record<string, number>>;
  totals: { paid: number; pending: number; total: number; count: number };
};

export const NO_CATEGORY = "Sin categoría";

/** Totales por mes (pagado y por pagar) y por categoría. Meses de más antiguo a más nuevo. */
export function summarize(rows: SummaryInput[]): Summary {
  const months = new Map<string, MonthRow>();
  const categories = new Map<string, number>();
  const cells: Record<string, Record<string, number>> = {};
  const totals = { paid: 0, pending: 0, total: 0, count: 0 };
  for (const r of rows) {
    if (r.status === "VOIDED") continue;
    const m = monthOf(r.date);
    const cat = r.category?.trim() || NO_CATEGORY;
    const row = months.get(m) ?? { month: m, paid: 0, pending: 0, total: 0, count: 0 };
    if (r.status === "PAID") row.paid += r.amount;
    else row.pending += r.amount;
    row.total += r.amount;
    row.count += 1;
    months.set(m, row);
    categories.set(cat, (categories.get(cat) ?? 0) + r.amount);
    cells[m] = cells[m] ?? {};
    cells[m][cat] = (cells[m][cat] ?? 0) + r.amount;
    if (r.status === "PAID") totals.paid += r.amount;
    else totals.pending += r.amount;
    totals.total += r.amount;
    totals.count += 1;
  }
  return {
    months: Array.from(months.values()).sort((a, b) => a.month.localeCompare(b.month)),
    categories: Array.from(categories, ([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total),
    cells,
    totals,
  };
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «diciembre 2026» */
export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
}

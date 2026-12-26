/**
 * 1.2 · Dinero de Inicio desde la caja por turno, sin contar dos veces.
 *
 * Desde que la sede abrió su primer turno de caja, lo cobrado se lee de la caja por turno (`SalePayment`,
 * `Refund`, `CashEntry`). Antes de ese momento se usa el histórico de la caja antigua (`PaymentHistory`,
 * `CashMovement`). La caja por turno también escribe en `PaymentHistory` (para la agenda y las liquidaciones),
 * así que el histórico antiguo nunca se suma desde el primer turno: ese es el corte.
 *
 * Definiciones (las usan los widgets de Inicio y el inicio de Finanzas):
 * - Cobrado: pagos aprobados de la caja (cualquier medio) menos devoluciones; antes del corte, pagos «Pagado».
 * - Pendiente: saldo de los cobros abiertos o parciales creados en el período; antes del corte, pagos «Pendiente».
 * - Ingresos de caja: lo cobrado más los ingresos manuales de la caja (menos devoluciones).
 * - Ingresos (`incomeOf`): todo lo que entró. Lo cobrado, los ingresos manuales y lo que llegó sin pasar por la caja
 *   (convenios y pagos en línea sin aplicar). Es la única cifra de «ingresos» de Inicio, Reportes, Sucursales y
 *   «Entradas y salidas»: si una pantalla necesita otra, que se llame distinto.
 * - Egresos de caja: gastos pagados desde la caja. Los retiros (dinero que sale a banco) no son gasto.
 */

export type MoneyRow = { at: Date; amount: number; treatment: string | null; doctorId: string | null; method?: string | null };
/** Dinero que no pasó por la caja: lo que pagó un convenio o un pago en línea que quedó sin aplicar a una cuenta. */
export type OtherIncome = MoneyRow & { id: string; kind: "agreement" | "online"; label: string; agreementId: string | null; saleId: string | null; patientId: string | null };
export type MoneyRows = {
  collected: MoneyRow[];
  pending: MoneyRow[];
  cashIn: MoneyRow[];
  cashOut: MoneyRow[];
  /** Ingresos manuales (no son cobros a pacientes): «Ingreso» de la caja y movimientos de ingreso antiguos. */
  manualIn: MoneyRow[];
  /** Lo que entró sin pasar por la caja. */
  otherIn: OtherIncome[];
  /** Cuántos pagos cobrados hay (un pago repartido en varios ítems cuenta una vez). */
  paidCount: number;
};

export type LegacyPayment = { recordedAt: Date; status: string; amount: number; treatment: string | null; doctorId: string | null; method?: string | null };
export type LegacyMovement = { recordedAt: Date; type: string; amount: number; method?: string | null };
export type ShiftPayment = {
  createdAt: Date;
  status: string;
  amount: number;
  method?: string | null;
  /** Ítems del cobro, para repartir el pago por tratamiento y profesional en proporción a su total. */
  items: Array<{ description: string; total: number; doctorId: string | null }>;
  saleDoctorId: string | null;
};
export type ShiftRefund = { createdAt: Date; amount: number; method?: string | null };
export type ShiftEntry = { createdAt: Date; type: string; amount: number; voided: boolean; method?: string | null };
export type OpenSale = { createdAt: Date; balance: number; status: string; doctorId: string | null };

/** ¿Este instante cae antes del primer turno de la sede? Sin turnos, todo es histórico. */
export const isLegacyTime = (at: Date, cutoff: Date | null) => cutoff === null || at < cutoff;

/** Reparte un pago entre los ítems del cobro en proporción a su total (pesos enteros, sin perder pesos). */
export function splitPayment(p: ShiftPayment): MoneyRow[] {
  const items = p.items.filter((i) => i.total > 0);
  const base = items.reduce((a, i) => a + i.total, 0);
  if (!items.length || base <= 0) return [{ at: p.createdAt, amount: p.amount, treatment: null, doctorId: p.saleDoctorId, method: p.method }];
  let left = p.amount;
  return items.map((i, idx) => {
    const amount = idx === items.length - 1 ? left : Math.round((p.amount * i.total) / base);
    left -= amount;
    return { at: p.createdAt, amount, treatment: i.description || null, doctorId: i.doctorId ?? p.saleDoctorId, method: p.method };
  });
}

export function buildMoneyRows(
  input: {
    legacyPayments: LegacyPayment[];
    legacyMovements: LegacyMovement[];
    payments: ShiftPayment[];
    refunds: ShiftRefund[];
    entries: ShiftEntry[];
    openSales: OpenSale[];
    other?: OtherIncome[];
  },
  cutoff: Date | null
): MoneyRows {
  const legacyPaid = input.legacyPayments.filter((p) => isLegacyTime(p.recordedAt, cutoff) && p.status === "PAID");
  const legacyPending = input.legacyPayments.filter((p) => isLegacyTime(p.recordedAt, cutoff) && p.status === "PENDING");
  const legacyMoves = input.legacyMovements.filter((m) => isLegacyTime(m.recordedAt, cutoff));
  const shiftPaid = input.payments.filter((p) => p.status !== "VOIDED").flatMap(splitPayment);
  const refunds: MoneyRow[] = input.refunds.map((r) => ({ at: r.createdAt, amount: -r.amount, treatment: null, doctorId: null, method: r.method }));
  const entries = input.entries.filter((e) => !e.voided);
  const toRow = (at: Date, amount: number, treatment: string | null = null, doctorId: string | null = null, method: string | null = null): MoneyRow => ({ at, amount, treatment, doctorId, method });

  const collected = [...legacyPaid.map((p) => toRow(p.recordedAt, p.amount, p.treatment, p.doctorId, p.method)), ...shiftPaid, ...refunds];
  const pending = [
    ...legacyPending.map((p) => toRow(p.recordedAt, p.amount, p.treatment, p.doctorId)),
    ...input.openSales.filter((s) => s.balance > 0 && (s.status === "OPEN" || s.status === "PARTIAL")).map((s) => toRow(s.createdAt, s.balance, null, s.doctorId)),
  ];
  const manualIn = [
    ...legacyMoves.filter((m) => m.type === "INCOME").map((m) => toRow(m.recordedAt, m.amount, null, null, m.method)),
    ...entries.filter((e) => e.type === "INCOME").map((e) => toRow(e.createdAt, e.amount, null, null, e.method)),
  ];
  // En la caja antigua los ingresos de caja eran solo los movimientos manuales; en la caja por turno, todo lo cobrado.
  const cashIn = [...manualIn, ...shiftPaid, ...refunds];
  const cashOut = [
    ...legacyMoves.filter((m) => m.type === "EXPENSE").map((m) => toRow(m.recordedAt, m.amount)),
    ...entries.filter((e) => e.type === "EXPENSE").map((e) => toRow(e.createdAt, e.amount)),
  ];
  const paidCount = legacyPaid.length + input.payments.filter((p) => p.status !== "VOIDED").length;
  return { collected, pending, cashIn, cashOut, manualIn, otherIn: input.other ?? [], paidCount };
}

/** Todo lo que entró, con las devoluciones ya restadas. */
export const incomeOf = (rows: Pick<MoneyRows, "collected" | "manualIn" | "otherIn">): MoneyRow[] => [...rows.collected, ...rows.manualIn, ...rows.otherIn];

export const sumRows = (rows: MoneyRow[]) => rows.reduce((a, r) => a + r.amount, 0);

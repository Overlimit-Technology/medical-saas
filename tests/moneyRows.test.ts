// 1.2 · Los widgets de dinero de Inicio leen la caja por turno sin contar dos veces (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMoneyRows, incomeOf, splitPayment, sumRows, type LegacyPayment, type ShiftPayment } from "../src/lib/cash/moneyRows";
import { chileDateString } from "../src/lib/chileTime";

const at = (iso: string) => new Date(iso);
// La sede abrió su primer turno de caja el 18-12 a las 09:00 de Chile.
const CUTOFF = at("2026-12-18T12:00:00Z");
const empty = { legacyPayments: [], legacyMovements: [], payments: [], refunds: [], entries: [], openSales: [] };

test("1.2: un cobro hecho en /caja aparece en Inicio el mismo día", () => {
  const cobro: ShiftPayment = {
    createdAt: at("2026-12-20T14:10:00Z"), // 11:10 en Chile
    status: "APPROVED",
    amount: 25_000,
    items: [{ description: "Kinesiología", total: 25_000, doctorId: "doc1" }],
    saleDoctorId: "doc1",
  };
  // La caja también lo refleja en el modelo antiguo (puente a la cita): no debe sumarse otra vez.
  const puente: LegacyPayment = { recordedAt: at("2026-12-20T14:10:01Z"), status: "PAID", amount: 25_000, treatment: "Kinesiología", doctorId: "doc1" };
  const rows = buildMoneyRows({ ...empty, payments: [cobro], legacyPayments: [puente] }, CUTOFF);

  const hoy = rows.collected.filter((r) => chileDateString(r.at) === "2026-12-20");
  assert.equal(sumRows(hoy), 25_000, "Ingresos cobrados del día");
  assert.equal(sumRows(rows.cashIn), 25_000, "Ingresos de caja del día");
  assert.equal(rows.paidCount, 1);
  assert.deepEqual(hoy.map((r) => [r.treatment, r.doctorId]), [["Kinesiología", "doc1"]]);
});

test("1.2: antes del primer turno se usa el histórico de la caja antigua", () => {
  const rows = buildMoneyRows(
    {
      ...empty,
      legacyPayments: [
        { recordedAt: at("2026-12-17T15:00:00Z"), status: "PAID", amount: 30_000, treatment: "Control", doctorId: "doc2" },
        { recordedAt: at("2026-12-17T16:00:00Z"), status: "PENDING", amount: 12_000, treatment: "Control", doctorId: "doc2" },
        { recordedAt: at("2026-12-19T16:00:00Z"), status: "PAID", amount: 99_999, treatment: "Puente", doctorId: null }, // después del corte
      ],
      legacyMovements: [
        { recordedAt: at("2026-12-17T18:00:00Z"), type: "INCOME", amount: 5_000 },
        { recordedAt: at("2026-12-17T18:30:00Z"), type: "EXPENSE", amount: 2_000 },
        { recordedAt: at("2026-12-19T18:30:00Z"), type: "EXPENSE", amount: 7_777 }, // después del corte: ya no se usa
      ],
      payments: [{ createdAt: at("2026-12-19T15:00:00Z"), status: "APPROVED", amount: 40_000, items: [], saleDoctorId: null }],
      entries: [
        { createdAt: at("2026-12-19T19:00:00Z"), type: "EXPENSE", amount: 3_000, voided: false },
        { createdAt: at("2026-12-19T19:10:00Z"), type: "WITHDRAWAL", amount: 50_000, voided: false },
        { createdAt: at("2026-12-19T19:20:00Z"), type: "EXPENSE", amount: 9_000, voided: true },
        { createdAt: at("2026-12-19T19:30:00Z"), type: "INCOME", amount: 1_000, voided: false },
      ],
    },
    CUTOFF
  );
  assert.equal(sumRows(rows.collected), 70_000, "30.000 antiguos + 40.000 de la caja; el puente posterior al corte no suma");
  assert.equal(sumRows(rows.pending), 12_000);
  assert.equal(sumRows(rows.manualIn), 6_000);
  assert.equal(sumRows(rows.cashIn), 46_000, "ingresos manuales + lo cobrado en la caja por turno");
  assert.equal(sumRows(rows.cashOut), 5_000, "gastos sin retiros ni anulados");
});

test("1.2: sin turnos de caja todo es histórico", () => {
  const rows = buildMoneyRows({ ...empty, legacyPayments: [{ recordedAt: at("2026-12-20T15:00:00Z"), status: "PAID", amount: 10_000, treatment: null, doctorId: null }] }, null);
  assert.equal(sumRows(rows.collected), 10_000);
});

test("1.2: anulados no suman, devoluciones restan y los saldos abiertos son lo pendiente", () => {
  const rows = buildMoneyRows(
    {
      ...empty,
      payments: [
        { createdAt: at("2026-12-20T15:00:00Z"), status: "APPROVED", amount: 20_000, items: [], saleDoctorId: "d" },
        { createdAt: at("2026-12-20T15:05:00Z"), status: "VOIDED", amount: 20_000, items: [], saleDoctorId: "d" },
      ],
      refunds: [{ createdAt: at("2026-12-20T16:00:00Z"), amount: 5_000 }],
      openSales: [
        { createdAt: at("2026-12-20T15:00:00Z"), balance: 8_000, status: "PARTIAL", doctorId: "d" },
        { createdAt: at("2026-12-20T15:00:00Z"), balance: 0, status: "PAID", doctorId: "d" },
        { createdAt: at("2026-12-20T15:00:00Z"), balance: 4_000, status: "OPEN", doctorId: null },
      ],
    },
    CUTOFF
  );
  assert.equal(sumRows(rows.collected), 15_000);
  assert.equal(rows.paidCount, 1);
  assert.equal(sumRows(rows.pending), 12_000);
});

test("1.2: un pago se reparte por ítem sin perder pesos", () => {
  const parts = splitPayment({
    createdAt: at("2026-12-20T15:00:00Z"),
    status: "APPROVED",
    amount: 10_000,
    items: [
      { description: "A", total: 1, doctorId: "x" },
      { description: "B", total: 1, doctorId: "y" },
      { description: "C", total: 1, doctorId: null },
    ],
    saleDoctorId: "z",
  });
  assert.equal(sumRows(parts), 10_000);
  assert.deepEqual(parts.map((p) => p.doctorId), ["x", "y", "z"], "sin profesional en el ítem se usa el del cobro");
});

test("ingresos: una sola suma con cobros, convenios y otros ingresos, menos devoluciones", () => {
  const rows = buildMoneyRows(
    {
      ...empty,
      payments: [{ createdAt: at("2026-12-20T15:00:00Z"), status: "APPROVED", amount: 40_000, method: "DEBIT", items: [], saleDoctorId: null }],
      refunds: [{ createdAt: at("2026-12-20T16:00:00Z"), amount: 10_000, method: "CASH" }],
      entries: [
        { createdAt: at("2026-12-20T17:00:00Z"), type: "INCOME", amount: 5_000, voided: false },
        { createdAt: at("2026-12-20T18:00:00Z"), type: "EXPENSE", amount: 13_400, voided: false },
      ],
      other: [{ id: "c1", kind: "agreement", at: at("2026-12-20T19:00:00Z"), amount: 20_000, label: "Isapre X", agreementId: "a", saleId: null, patientId: null, treatment: null, doctorId: null }],
    },
    CUTOFF
  );
  assert.equal(sumRows(incomeOf(rows)), 55_000, "lo que salió de la caja no baja los ingresos");
  assert.deepEqual(rows.collected.map((r) => r.method), ["DEBIT", "CASH"]);
});

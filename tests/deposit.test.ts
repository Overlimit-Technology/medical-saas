// 3.2 · Abono al reservar y pago de deudas desde el portal: reglas puras.
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_HOLD_MINUTES, depositAmount, depositLabel, expiryDecision, holdMinutes, normalizeDeposit } from "../src/lib/payments/deposit";
import { debtPaymentKey } from "../src/lib/payments/rules";

const clp = (n: number) => `$${n.toLocaleString("es-CL")}`;

test("3.2 · monto del abono: fijo (sin pasar el precio), porcentaje y mínimo", () => {
  assert.equal(depositAmount(45000, "FIXED", 10000), 10000);
  assert.equal(depositAmount(8000, "FIXED", 10000), 8000, "un abono fijo nunca supera el precio");
  assert.equal(depositAmount(0, "FIXED", 10000), 10000, "sin precio, se cobra el fijo");
  assert.equal(depositAmount(45000, "PERCENT", 30), 13500);
  assert.equal(depositAmount(45999, "PERCENT", 33), 15180);
  assert.equal(depositAmount(45000, "PERCENT", 150), 45000, "el porcentaje se limita a 100");
  assert.equal(depositAmount(200, "PERCENT", 10), 0, "bajo el mínimo no se pide abono");
  assert.equal(depositAmount(45000, null, 10), 0);
  assert.equal(depositAmount(45000, "OTRO", 10), 0);
});

test("3.2 · validación del abono en el tratamiento", () => {
  assert.deepEqual(normalizeDeposit(null, 5), { ok: true, mode: null, value: null });
  assert.deepEqual(normalizeDeposit("", ""), { ok: true, mode: null, value: null });
  assert.deepEqual(normalizeDeposit("PERCENT", 30), { ok: true, mode: "PERCENT", value: 30 });
  assert.equal(normalizeDeposit("PERCENT", 101).ok, false);
  assert.equal(normalizeDeposit("FIXED", 0).ok, false);
  assert.equal(normalizeDeposit("FIXED", 1.5).ok, false);
  assert.equal(normalizeDeposit("CUOTA", 10).ok, false);
  assert.equal(depositLabel("PERCENT", 30, clp), "Abono 30 %");
  assert.equal(depositLabel("FIXED", 10000, clp), "Abono $10.000");
  assert.equal(depositLabel(null, 10000, clp), null);
});

test("3.2 · plazo para pagar y liberación de la hora", () => {
  assert.equal(holdMinutes(null), DEFAULT_HOLD_MINUTES);
  assert.equal(holdMinutes(5), 10);
  assert.equal(holdMinutes(5000), 1440);
  assert.equal(holdMinutes(45), 45);
  const now = new Date("2026-12-21T15:00:00Z");
  const past = new Date("2026-12-21T14:59:00Z");
  const future = new Date("2026-12-21T15:10:00Z");
  assert.equal(expiryDecision({ status: "PENDING", expiresAt: past }, { status: "SCHEDULED" }, now), "EXPIRE_AND_RELEASE");
  assert.equal(expiryDecision({ status: "PENDING", expiresAt: past }, { status: "CONFIRMED" }, now), "EXPIRE", "recepción ya la confirmó: no se libera");
  assert.equal(expiryDecision({ status: "PENDING", expiresAt: past }, null, now), "EXPIRE");
  assert.equal(expiryDecision({ status: "PENDING", expiresAt: future }, { status: "SCHEDULED" }, now), "SKIP");
  assert.equal(expiryDecision({ status: "APPROVED", expiresAt: past }, { status: "SCHEDULED" }, now), "SKIP");
});

test("3.2 · dos clics en «Pagar» dentro de 10 minutos abren el mismo cobro", () => {
  const a = debtPaymentKey("sale1", 25000, new Date("2026-12-21T15:01:00Z"));
  const b = debtPaymentKey("sale1", 25000, new Date("2026-12-21T15:08:59Z"));
  const c = debtPaymentKey("sale1", 25000, new Date("2026-12-21T15:11:00Z"));
  const d = debtPaymentKey("sale1", 20000, new Date("2026-12-21T15:01:00Z"));
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d, "si cambió el saldo es otro cobro");
});

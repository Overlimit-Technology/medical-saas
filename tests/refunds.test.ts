// 3.3 · Devoluciones y pagos duplicados: reglas y devolución idempotente contra el Mercado Pago falso.
import assert from "node:assert/strict";
import test from "node:test";
import { isDuplicatePayment, refundAmount, refundKey, statusAfterRefund } from "../src/lib/payments/rules";
import { mercadoPagoExchangeCode, mercadoPagoProvider } from "../src/server/payments/providers/mercadoPago";

type Fake = { url: string; state: () => { calls: Array<{ path: string }> }; close: () => Promise<void> };
const loadFake = () => import("./fakes/fakeMercadoPago.mjs" as string) as Promise<{ FAKE_MP: { clientId: string; clientSecret: string; code: string }; startFakeMercadoPago: (i: { port: number }) => Promise<Fake> }>;
const env = process.env as Record<string, string | undefined>;

const base = { clinicId: "c1", patientId: "p1", amount: 25000, saleId: "s1", appointmentId: null, status: "APPROVED" };
const at = (iso: string) => new Date(iso);

test("3.3 · duplicado: mismo paciente, monto y deuda, menos de 10 minutos", () => {
  const a = { ...base, id: "a", approvedAt: at("2026-12-21T15:00:00Z") };
  assert.equal(isDuplicatePayment({ ...base, id: "b", approvedAt: at("2026-12-21T15:09:00Z") }, a), true);
  assert.equal(isDuplicatePayment({ ...base, id: "b", approvedAt: at("2026-12-21T15:11:00Z") }, a), false, "pasados 10 minutos no es alerta");
  assert.equal(isDuplicatePayment({ ...base, id: "b", amount: 20000, approvedAt: at("2026-12-21T15:01:00Z") }, a), false, "otro monto");
  assert.equal(isDuplicatePayment({ ...base, id: "b", saleId: "s2", approvedAt: at("2026-12-21T15:01:00Z") }, a), false, "otra deuda");
  assert.equal(isDuplicatePayment({ ...base, id: "b", patientId: "p2", approvedAt: at("2026-12-21T15:01:00Z") }, a), false, "otro paciente");
  assert.equal(isDuplicatePayment({ ...base, id: "b", status: "REJECTED", approvedAt: at("2026-12-21T15:01:00Z") }, a), false, "rechazado no cuenta");
  assert.equal(isDuplicatePayment({ ...a }, a), false, "el mismo pago no es duplicado");
  // Abonos: la misma cita cuenta como la misma deuda.
  const dep = { ...base, saleId: null, appointmentId: "ap1", id: "d1", approvedAt: at("2026-12-21T15:00:00Z") };
  assert.equal(isDuplicatePayment({ ...dep, id: "d2", approvedAt: at("2026-12-21T15:03:00Z") }, dep), true);
});

test("3.3 · devolución parcial y luego total: montos y estados", () => {
  const p = { amount: 25000, refundedAmount: 0, status: "APPROVED" };
  assert.deepEqual(refundAmount(p, 10000), { ok: true, amount: 10000 });
  assert.equal(statusAfterRefund(25000, 10000), "PARTIALLY_REFUNDED");
  const after = { amount: 25000, refundedAmount: 10000, status: "PARTIALLY_REFUNDED" };
  assert.deepEqual(refundAmount(after, null), { ok: true, amount: 15000 }, "sin monto = el resto");
  assert.equal(refundAmount(after, 15001).ok, false);
  assert.equal(statusAfterRefund(25000, 25000), "REFUNDED");
  assert.equal(refundAmount({ amount: 25000, refundedAmount: 25000, status: "REFUNDED" }, null).ok, false, "nada que devolver");
  assert.notEqual(refundKey("pay", 0, 10000), refundKey("pay", 10000, 10000), "la segunda devolución parcial es otro pedido");
});

test("3.3 · un doble clic en «Devolver» no devuelve dos veces (clave de idempotencia)", async () => {
  const { FAKE_MP, startFakeMercadoPago } = await loadFake();
  const fake = await startFakeMercadoPago({ port: 4022 });
  env.MP_API_BASE_URL = fake.url;
  try {
    const tokens = await mercadoPagoExchangeCode({ clientId: FAKE_MP.clientId, clientSecret: FAKE_MP.clientSecret, code: FAKE_MP.code, redirectUri: "x" });
    const mp = mercadoPagoProvider(tokens.accessToken);
    const charge = await mp.createOnlineCharge({ reference: "pay_r", amount: 30000, title: "Abono", notificationUrl: "x", returnUrl: "x", idempotencyKey: "pref_pay_r" });
    const paid = (await (await fetch(`${fake.url}/__control/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ preferenceId: charge.externalId }) })).json()) as { id: number };
    const key = refundKey("pay_r", 0, 10000);
    const first = await mp.refund(String(paid.id), 10000, key);
    const second = await mp.refund(String(paid.id), 10000, key);
    assert.equal(first.externalRefundId, second.externalRefundId);
    const remote = await mp.getPayment(String(paid.id));
    assert.equal(remote?.status, "APPROVED", "solo se devolvieron $10.000 de $30.000");
  } finally {
    delete env.MP_API_BASE_URL;
    await fake.close();
  }
});

// 3.1 · Capa de pagos: reglas, adaptador de Mercado Pago contra el servidor falso, firma del webhook, Klap preparado y simulado.
// Ejecutar con DATABASE_URL definida (no se conecta a la base).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { canMoveTo, fromMercadoPagoStatus, refundAmount, refundable, statusAfterRefund, paymentEventKey } from "../src/lib/payments/rules";
import { chileDayKey } from "../src/lib/payments/dates";
import {
  mercadoPagoAccount,
  mercadoPagoAuthorizeUrl,
  mercadoPagoExchangeCode,
  mercadoPagoProvider,
  mercadoPagoRefresh,
  validMercadoPagoSignature,
} from "../src/server/payments/providers/mercadoPago";
import { klapProvider } from "../src/server/payments/providers/klap";
import { simulateOnlineResult, simulatedPaymentProvider } from "../src/server/payments/providers/simulated";

type Fake = { url: string; state: () => { calls: Array<{ method: string; path: string; body: Record<string, unknown> | null; idempotencyKey: string | null }> }; close: () => Promise<void> };
const loadFake = () => import("./fakes/fakeMercadoPago.mjs" as string) as Promise<{ FAKE_MP: { clientId: string; clientSecret: string; code: string; userId: number }; startFakeMercadoPago: (i: { port: number }) => Promise<Fake> }>;
const env = process.env as Record<string, string | undefined>;

test("3.1 · reglas: estados de Mercado Pago, transiciones y montos devolvibles", () => {
  assert.equal(fromMercadoPagoStatus("approved"), "APPROVED");
  assert.equal(fromMercadoPagoStatus("in_process"), "PENDING");
  assert.equal(fromMercadoPagoStatus("charged_back"), "REFUNDED");
  assert.equal(canMoveTo("PENDING", "APPROVED"), true);
  assert.equal(canMoveTo("APPROVED", "PENDING"), false);
  assert.equal(canMoveTo("EXPIRED", "APPROVED"), true, "pago tardío se acepta");
  assert.equal(canMoveTo("REFUNDED", "APPROVED"), false);
  const p = { amount: 25000, refundedAmount: 5000, status: "PARTIALLY_REFUNDED" };
  assert.equal(refundable(p), 20000);
  assert.deepEqual(refundAmount(p, null), { ok: true, amount: 20000 });
  assert.equal(refundAmount(p, 30000).ok, false);
  assert.equal(refundAmount({ ...p, status: "PENDING" }, 100).ok, false);
  assert.equal(statusAfterRefund(25000, 25000), "REFUNDED");
  assert.equal(statusAfterRefund(25000, 1000), "PARTIALLY_REFUNDED");
  assert.equal(paymentEventKey("mercadopago", "1", "APPROVED"), "mercadopago:1:APPROVED");
  // Corte del turno en línea por día de Chile (00:30 UTC del 21 es todavía 20 en Santiago).
  assert.equal(chileDayKey(new Date("2026-12-21T00:30:00Z")), "2026-12-20");
});

test("3.1 · firma del webhook de Mercado Pago", () => {
  const secret = "mp-secret";
  const ts = "1766235600";
  const v1 = createHmac("sha256", secret).update(`id:123456;request-id:req-1;ts:${ts};`).digest("hex");
  assert.equal(validMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "123456", secret }), true);
  assert.equal(validMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "999", secret }), false);
  assert.equal(validMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "123456", secret: undefined }), false);
  assert.equal(validMercadoPagoSignature({ signature: null, requestId: "req-1", dataId: "123456", secret }), false);
  // Alfanumérico: el id va en minúsculas.
  const v2 = createHmac("sha256", secret).update(`id:ord01abc;ts:${ts};`).digest("hex");
  assert.equal(validMercadoPagoSignature({ signature: `ts=${ts},v1=${v2}`, requestId: null, dataId: "ORD01ABC", secret }), true);
  // Antigüedad máxima opcional.
  assert.equal(validMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "123456", secret, now: (Number(ts) + 3600) * 1000, toleranceSeconds: 300 }), false);
});

test("3.1 · Mercado Pago contra el servidor falso: OAuth, Checkout Pro, estado, búsqueda, devoluciones y Point", async () => {
  const { FAKE_MP, startFakeMercadoPago } = await loadFake();
  const fake = await startFakeMercadoPago({ port: 4021 });
  env.MP_API_BASE_URL = fake.url;
  env.MP_AUTH_BASE_URL = "https://auth.mercadopago.cl";
  try {
    const authorize = new URL(mercadoPagoAuthorizeUrl({ clientId: FAKE_MP.clientId, redirectUri: "https://app.zensya.cl/api/payments/mercadopago/callback", state: "abc" }));
    assert.equal(authorize.searchParams.get("response_type"), "code");
    assert.equal(authorize.searchParams.get("state"), "abc");

    await assert.rejects(mercadoPagoExchangeCode({ clientId: FAKE_MP.clientId, clientSecret: FAKE_MP.clientSecret, code: "MALO", redirectUri: "x" }));
    const tokens = await mercadoPagoExchangeCode({ clientId: FAKE_MP.clientId, clientSecret: FAKE_MP.clientSecret, code: FAKE_MP.code, redirectUri: "x" });
    assert.match(tokens.accessToken, /^APP_USR-fake-/);
    assert.equal(tokens.userId, String(FAKE_MP.userId));
    assert.ok(tokens.expiresAt && tokens.expiresAt > new Date());
    const refreshed = await mercadoPagoRefresh({ clientId: FAKE_MP.clientId, clientSecret: FAKE_MP.clientSecret, refreshToken: tokens.refreshToken! });
    assert.notEqual(refreshed.accessToken, tokens.accessToken);
    assert.equal((await mercadoPagoAccount(tokens.accessToken)).label, "CLINICAPRUEBA");

    const mp = mercadoPagoProvider(tokens.accessToken);
    // Checkout Pro en CLP, con referencia, aviso y clave de idempotencia; la misma clave devuelve el mismo enlace.
    const input = { reference: "pay_1", amount: 25000, title: "Control kinesiología", notificationUrl: "https://app.zensya.cl/api/payments/webhook/mercadopago?clinic=c1", returnUrl: "https://app.zensya.cl/pago/retorno/pay_1", idempotencyKey: "pref_pay_1" };
    const charge = await mp.createOnlineCharge(input);
    const again = await mp.createOnlineCharge(input);
    assert.equal(charge.externalId, again.externalId);
    const prefCall = fake.state().calls.find((c) => c.path === "/checkout/preferences")!;
    assert.equal(prefCall.idempotencyKey, "pref_pay_1");
    assert.equal((prefCall.body as { external_reference: string }).external_reference, "pay_1");
    assert.equal(((prefCall.body as { items: Array<{ currency_id: string }> }).items[0]).currency_id, "CLP");

    // El paciente paga en el checkout (el falso lo simula) y se consulta el estado.
    const paid = (await (await fetch(`${fake.url}/__control/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ preferenceId: charge.externalId }) })).json()) as { id: number };
    const remote = await mp.getPayment(String(paid.id));
    assert.equal(remote?.status, "APPROVED");
    assert.equal(remote?.reference, "pay_1");
    assert.equal(remote?.amount, 25000);
    assert.equal(remote?.last4, "4242");
    assert.equal((await mp.findByReference("pay_1")).length, 1);
    assert.equal(await mp.getPayment("123"), null);

    // Devolución parcial y luego el resto.
    const r1 = await mp.refund(String(paid.id), 5000, "ref_1");
    assert.deepEqual([r1.status, r1.amount], ["APPROVED", 5000]);
    await assert.rejects(mp.refund(String(paid.id), 50000, "ref_2"));
    const r2 = await mp.refund(String(paid.id), null, "ref_3");
    assert.equal(r2.amount, 20000);
    assert.equal((await mp.getPayment(String(paid.id)))?.status, "REFUNDED");

    // Máquinas Point: listar, cobrar, pendiente, aprobado; cancelar otra; terminal apagado.
    const point = mp.terminals()!;
    const terminals = await point.listTerminals();
    assert.equal(terminals.length, 2);
    assert.equal(await point.terminalStatus(terminals[0].id), "ONLINE");
    const { providerId } = await point.charge({ terminalId: terminals[0].id, amount: 18000, reference: "sale:12", idempotencyKey: "pos_key_1" });
    assert.equal(await point.status(providerId), null, "en la máquina: sigue pendiente");
    await fetch(`${fake.url}/__control/order`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: providerId, status: "processed", cardType: "credit_card" }) });
    const done = await point.status(providerId);
    assert.equal(done?.status, "APPROVED");
    assert.equal(done?.cardType, "CREDIT");
    const second = await point.charge({ terminalId: terminals[0].id, amount: 9000, reference: "sale:13", idempotencyKey: "pos_key_2" });
    assert.deepEqual(await point.cancel(second.providerId), { ok: true });
    assert.equal((await point.status(second.providerId))?.status, "CANCELLED");
    await assert.rejects(point.charge({ terminalId: "NEWLAND_N950__OFF", amount: 1000, reference: "sale:14", idempotencyKey: "pos_key_3" }));
    assert.deepEqual(await point.reverse(providerId), { ok: true });

    // Token revocado: error de acceso claro.
    await assert.rejects(mercadoPagoProvider("APP_USR-revocado").getPayment("1"), /Vuelve a conectar/);
  } finally {
    delete env.MP_API_BASE_URL;
    delete env.MP_AUTH_BASE_URL;
    await fake.close();
  }
});

test("3.1 · Klap preparado: sin documentación responde «no habilitado»; con KLAP_MODE=simulado usa el simulado", async () => {
  delete env.KLAP_MODE;
  const real = klapProvider({ origin: "http://localhost:3000" });
  await assert.rejects(real.createOnlineCharge({ reference: "x", amount: 1000, title: "x", notificationUrl: "x", returnUrl: "x", idempotencyKey: "k" }), /Klap todavía no está habilitado/);
  assert.equal(real.terminals(), null);
  env.KLAP_MODE = "simulado";
  try {
    const sim = klapProvider({ origin: "http://localhost:3000" });
    assert.equal(sim.key, "klap");
    const c = await sim.createOnlineCharge({ reference: "pay_k", amount: 1000, title: "x", notificationUrl: "x", returnUrl: "x", idempotencyKey: "k" });
    assert.match(c.checkoutUrl, /\/pago-simulado\/pay_k$/);
  } finally {
    delete env.KLAP_MODE;
  }
});

test("3.1 · simulado: aprobar, rechazar (monto terminado en 1) y devolver", async () => {
  const sim = simulatedPaymentProvider({ origin: "http://localhost:3000/" });
  const charge = await sim.createOnlineCharge({ reference: "pay_s", amount: 12000, title: "x", notificationUrl: "x", returnUrl: "x", idempotencyKey: "k" });
  assert.equal(charge.checkoutUrl, "http://localhost:3000/pago-simulado/pay_s");
  const ok = simulateOnlineResult({ reference: "pay_s", amount: 12000, approve: true });
  assert.equal(ok.status, "APPROVED");
  assert.equal((await sim.findByReference("pay_s"))[0].externalPaymentId, ok.externalPaymentId);
  assert.equal(simulateOnlineResult({ reference: "pay_r", amount: 12001, approve: true }).status, "REJECTED");
  const refund = await sim.refund(ok.externalPaymentId, 2000, "r");
  assert.deepEqual([refund.status, refund.amount], ["APPROVED", 2000]);
  assert.equal((await sim.terminals()!.listTerminals()).length, 2);
});

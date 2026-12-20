// 3.5 · Cobro de la suscripción: composición de la cuota, cambio de plan, morosidad, solo lectura y Flow (falso).
import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedWhileReadOnly,
  billingDayOf,
  billingWindow,
  effectivePlanKey,
  canMoveTo,
  clpFromUf,
  composeFee,
  daysBetween,
  dueDayOf,
  dunningStep,
  extraProfessionals,
  nextPeriod,
  planChange,
} from "../src/lib/billing/subscription";
import { flowSign, fromFlowStatus, realFlowClient, simulatedFlowClient } from "../src/server/billing/flow";

type Fake = { url: string; state: () => { calls: Array<{ path: string; params: Record<string, string> }> }; close: () => Promise<void> };
const loadFake = () => import("./fakes/fakeFlow.mjs" as string) as Promise<{ FAKE_FLOW: { apiKey: string; secret: string }; startFakeFlow: (i: { port: number }) => Promise<Fake> }>;

test("3.5 · cuota desglosada: plan + profesionales extra (Esencial) + canales + WhatsApp del mes anterior, con IVA", () => {
  const fee = composeFee({
    planKey: "esencial",
    professionals: 3,
    paidChannels: [{ label: "Instagram", feeClp: 5000 }],
    whatsappOverage: { count: 40, unitClp: 35, period: "2026-11" },
  });
  assert.deepEqual(
    fee.lines.map((l) => [l.kind, l.netClp]),
    [
      ["PLAN", 10000],
      ["EXTRA_PROFESSIONALS", 10000],
      ["CHANNEL", 5000],
      ["WHATSAPP_OVERAGE", 1400],
    ]
  );
  assert.equal(fee.net, 26400);
  assert.equal(fee.iva, 5016);
  assert.equal(fee.total, 31416);
  // Plus no cobra profesionales sueltos y los canales vienen incluidos (no llegan como pagados).
  const plus = composeFee({ planKey: "pro", professionals: 12, paidChannels: [], whatsappOverage: null });
  assert.deepEqual(plus.lines.map((l) => [l.kind, l.netClp]), [["PLAN", 119000]], "la llave antigua «pro» se lee como Plus");
  assert.equal(extraProfessionals("consulta", 9), 0);
});

test("3.5 · primer mes de entrada a $990 (+ IVA), sin extras", () => {
  const fee = composeFee({ planKey: "consulta", professionals: 9, paidChannels: [{ label: "Messenger", feeClp: 5000 }], whatsappOverage: null, entryPriceClp: 990 });
  assert.deepEqual(fee.lines.map((l) => [l.kind, l.netClp]), [["ENTRY", 990]]);
  assert.equal(fee.total, 1178);
});

test("3.5 · cambio de plan: subir cobra la diferencia proporcional; bajar parte el próximo período", () => {
  const up = planChange({ from: "consulta", to: "plus", today: "2026-12-16", periodStart: "2026-12-01", periodEnd: "2027-01-01" });
  assert.equal(up.kind, "UPGRADE");
  assert.equal(up.daysTotal, 31);
  assert.equal(up.daysLeft, 16);
  assert.equal(up.prorationNet, Math.round((60000 * 16) / 31));
  const down = planChange({ from: "total", to: "plus", today: "2026-12-16", periodStart: "2026-12-01", periodEnd: "2027-01-01" });
  assert.deepEqual([down.kind, down.prorationNet], ["DOWNGRADE", 0]);
  assert.equal(planChange({ from: "basic", to: "consulta", today: "2026-12-16", periodStart: "2026-12-01", periodEnd: "2027-01-01" }).kind, "SAME");
  assert.equal(canMoveTo("esencial", 6).ok, false);
  const msg = canMoveTo("esencial", 6);
  assert.match(!msg.ok ? msg.reason : "", /Pásate a Consulta/);
  assert.equal(canMoveTo("esencial", 5).ok, true);
});

test("3.5 · períodos y vencimientos", () => {
  assert.equal(nextPeriod("2026-12"), "2027-01");
  assert.equal(billingDayOf(31), 28);
  assert.equal(billingDayOf(null, new Date("2026-12-15T15:00:00Z")), 15);
  assert.equal(dueDayOf("2027-02", 30), "2027-02-28");
  assert.equal(daysBetween("2026-12-28", "2027-01-04"), 7);
  assert.deepEqual(billingWindow("2026-12-20", 15), { start: "2026-12-15", end: "2027-01-15" });
  assert.deepEqual(billingWindow("2027-01-10", 15), { start: "2026-12-15", end: "2027-01-15" });
  const sub = { planKey: "total", pendingPlanKey: "plus", pendingFrom: "2027-01" };
  assert.equal(effectivePlanKey(sub, "2026-12"), "total");
  assert.equal(effectivePlanKey(sub, "2027-01"), "plus");
  assert.equal(effectivePlanKey({ planKey: "enterprise", pendingPlanKey: null, pendingFrom: null }, "2027-01"), "total");
});

test("3.5 · morosidad: recordatorios el día del cobro, a los 3 y a los 6 días; solo lectura a los 7", () => {
  const c = { status: "PENDING", dueDay: "2026-12-05", reminderCount: 0 };
  assert.deepEqual(dunningStep(c, "2026-12-04"), { remind: null, lock: false, daysOverdue: 0 });
  assert.deepEqual(dunningStep(c, "2026-12-05"), { remind: 0, lock: false, daysOverdue: 0 });
  assert.deepEqual(dunningStep({ ...c, reminderCount: 1 }, "2026-12-06"), { remind: null, lock: false, daysOverdue: 1 });
  assert.deepEqual(dunningStep({ ...c, reminderCount: 1 }, "2026-12-08"), { remind: 1, lock: false, daysOverdue: 3 });
  assert.deepEqual(dunningStep({ ...c, reminderCount: 2 }, "2026-12-11"), { remind: 2, lock: false, daysOverdue: 6 });
  assert.deepEqual(dunningStep({ ...c, reminderCount: 3 }, "2026-12-12"), { remind: null, lock: true, daysOverdue: 7 });
  assert.equal(dunningStep(c, "2026-12-12").remind, 2, "si el cron no corrió, manda el último que corresponde (uno solo)");
  assert.deepEqual(dunningStep({ ...c, status: "PAID" }, "2026-12-20"), { remind: null, lock: false, daysOverdue: 0 });
});

test("3.5 · solo lectura: se puede ver todo (fichas incluidas) y pagar; no crear", () => {
  assert.equal(allowedWhileReadOnly("GET", "/api/clinical-records/abc"), true);
  assert.equal(allowedWhileReadOnly("POST", "/api/billing/card"), true);
  assert.equal(allowedWhileReadOnly("POST", "/api/appointments"), false);
  assert.equal(allowedWhileReadOnly("POST", "/api/caja/ventas"), false);
  assert.equal(allowedWhileReadOnly("PATCH", "/api/clinical-records/abc"), false);
  assert.equal(allowedWhileReadOnly("POST", "/api/auth/logout"), true);
  assert.equal(allowedWhileReadOnly("POST", "/api/clinics/select"), true);
  assert.equal(allowedWhileReadOnly("DELETE", "/api/patients/abc"), false);
  assert.equal(clpFromUf(2.5, 39000), 97500);
});

test("3.5 · Flow: firma, cliente, tarjeta, cobro aprobado y rechazado (servidor falso)", async () => {
  assert.equal(flowSign({ b: 2, a: "x", s: "ignorar" }, "k"), flowSign({ a: "x", b: 2 }, "k"), "orden alfabético y sin «s»");
  assert.equal(fromFlowStatus(2), "PAID");
  assert.equal(fromFlowStatus("1"), "PENDING");
  assert.equal(fromFlowStatus(3), "REJECTED");
  const { FAKE_FLOW, startFakeFlow } = await loadFake();
  const fake = await startFakeFlow({ port: 4031 });
  try {
    const flow = realFlowClient({ apiKey: FAKE_FLOW.apiKey, secret: FAKE_FLOW.secret, baseUrl: fake.url });
    const { customerId } = await flow.createCustomer({ name: "Clínica de prueba", email: "pagos@clinica.test", externalId: "clinic_1" });
    const reg = await flow.startCardRegister({ customerId, returnUrl: "https://app.zensya.cl/api/billing/flow/return" });
    assert.match(reg.url, /\?token=tok_/);
    const card = await flow.cardStatus(reg.token);
    assert.deepEqual([card.status, card.last4, card.customerId], ["ACTIVE", "4242", customerId]);
    const paid = await flow.charge({ customerId, amount: 70210, subject: "Zensya · Consulta · 2026-12", commerceOrder: "sub_1" });
    assert.equal(paid.status, "PAID");
    assert.equal((await flow.chargeStatus(paid.flowOrder!)).status, "PAID");
    const rejected = await flow.charge({ customerId, amount: 70211, subject: "x", commerceOrder: "sub_2" });
    assert.equal(rejected.status, "REJECTED");
    // Firma mala → error claro.
    await assert.rejects(realFlowClient({ apiKey: FAKE_FLOW.apiKey, secret: "otra", baseUrl: fake.url }).createCustomer({ name: "x", email: "x@x.cl", externalId: "x" }), /Flow/);
    assert.ok(fake.state().calls.every((c) => c.params.s && c.params.apiKey === FAKE_FLOW.apiKey));
  } finally {
    await fake.close();
  }
  const sim = simulatedFlowClient();
  assert.equal((await sim.charge({ customerId: "c", amount: 1000, subject: "x", commerceOrder: "o" })).status, "PAID");
  assert.equal((await sim.charge({ customerId: "c", amount: 1001, subject: "x", commerceOrder: "o" })).status, "REJECTED");
});

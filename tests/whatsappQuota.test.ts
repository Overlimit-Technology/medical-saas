import assert from "node:assert/strict";
import test from "node:test";
import {
  crossedThresholds,
  includedMessages,
  overageChargeClp,
  overageCount,
  previousPeriod,
  quotaDecision,
  quotaPeriod,
  usageLabel,
} from "../src/lib/messaging/whatsappQuota";
import { memoryQuota } from "../src/server/messaging/whatsappQuota";
import { channelBlock, planChannels, type RecipientFacts } from "../src/server/messaging/policy";

test("2.4 · cupo por plan (llaves nuevas y antiguas)", () => {
  assert.deepEqual(["esencial", "consulta", "plus", "total"].map(includedMessages), [100, 300, 1000, 2000]);
  assert.deepEqual(["basic", "pro", "enterprise"].map(includedMessages), [300, 1000, 2000]);
});

test("2.4 · mes en hora de Chile y cambio de mes", () => {
  // 1 de enero 02:00 UTC = 31 de diciembre en Chile (UTC-3 en verano).
  assert.equal(quotaPeriod(new Date("2027-01-01T02:00:00Z")), "2026-12");
  assert.equal(quotaPeriod(new Date("2027-01-01T04:00:00Z")), "2027-01");
  assert.equal(previousPeriod("2027-01"), "2026-12");
  assert.equal(previousPeriod("2026-07"), "2026-06");
});

test("2.4 · decisión: dentro del cupo, sobre el cupo con y sin cobro extra", () => {
  assert.deepEqual(quotaDecision({ sent: 299, included: 300, overageEnabled: false }), { allowed: true, extra: false });
  assert.deepEqual(quotaDecision({ sent: 300, included: 300, overageEnabled: true }), { allowed: true, extra: true });
  assert.deepEqual(quotaDecision({ sent: 300, included: 300, overageEnabled: false }), { allowed: false, extra: true });
  assert.equal(overageCount(310, 300), 10);
  assert.equal(overageCount(200, 300), 0);
  assert.equal(overageChargeClp(10), 350);
  assert.equal(usageLabel(187, 300), "187 de 300 mensajes este mes");
  assert.equal(usageLabel(1500, 2000), "1.500 de 2.000 mensajes este mes");
});

test("2.4 · avisos al 80 % y al 100 %, una vez cada uno", () => {
  assert.deepEqual(crossedThresholds(239, 240, 300), [80]);
  assert.deepEqual(crossedThresholds(240, 241, 300), []);
  assert.deepEqual(crossedThresholds(299, 300, 300), [100]);
  assert.deepEqual(crossedThresholds(300, 301, 300), []);
  assert.deepEqual(crossedThresholds(0, 1, 1), [80, 100]);
});

test("2.4 · contador: suma por mes, parte de cero el mes siguiente y avisa", async () => {
  const q = memoryQuota({ included: 5, overageEnabled: false });
  const dec = new Date("2026-12-15T15:00:00Z");
  for (let i = 0; i < 5; i++) await q.record("c1", dec);
  const full = await q.status("c1", dec);
  assert.deepEqual([full.sent, full.allowed, full.overage], [5, false, 0]);
  assert.deepEqual(q.alerts.map((a) => a.threshold), [80, 100]);
  // Otra sede no se mezcla.
  assert.equal((await q.status("c2", dec)).sent, 0);
  // Mes nuevo.
  const jan = new Date("2027-01-03T15:00:00Z");
  assert.deepEqual([(await q.status("c1", jan)).sent, (await q.status("c1", jan)).allowed], [0, true]);
  // Con cobro extra se sigue enviando y se cuenta el exceso.
  q.state.overageEnabled = true;
  await q.record("c1", dec);
  await q.record("c1", dec);
  const over = await q.status("c1", dec);
  assert.deepEqual([over.sent, over.allowed, over.overage], [7, true, 2]);
});

test("2.4 · sin cobro extra y cupo agotado: el aviso sale por correo", () => {
  const r: RecipientFacts = { email: "p@example.com", phoneE164: "+56912345678", communicationsConsent: true, channelConsent: {} };
  assert.equal(channelBlock("whatsapp", r, true, { connected: true, templateApproved: true, quotaReached: true }), "WA_QUOTA");
  const plan = planChannels("auto", r, true, { connected: true, templateApproved: true, quotaReached: true });
  assert.deepEqual(plan.usable, ["email"]);
  assert.deepEqual(plan.blocked, [{ channel: "whatsapp", code: "WA_QUOTA" }]);
});

// Ejecutar: npm run test:gestion
// Regla de la cuota mensual de IA (docs/SUPERADMIN-GESTION.md, 3.3): por defecto nada se bloquea.
import assert from "node:assert/strict";
import test from "node:test";
import { AiQuotaExceededError, evaluateQuota, isAiQuotaExceededError } from "../src/server/ai/quota";

test("por defecto (AVISAR, sin cuota, sin pausa) no bloquea", () => {
  const r = evaluateQuota({ used: 10_000_000, quota: null, rule: "AVISAR", paused: false });
  assert.equal(r.blocked, false);
  assert.equal(r.level, "ok");
  assert.equal(r.pct, null);
});

test("AVISAR y COBRAR_EXCESO nunca bloquean, ni al 200 %", () => {
  for (const rule of ["AVISAR", "COBRAR_EXCESO"] as const) {
    const r = evaluateQuota({ used: 2_000, quota: 1_000, rule, paused: false });
    assert.equal(r.blocked, false, rule);
    assert.equal(r.level, "excedida", rule);
    assert.equal(r.pct, 200, rule);
    assert.equal(r.overageTokens, 1_000, rule);
  }
});

test("PAUSAR sin cuota no bloquea; con cuota agotada bloquea", () => {
  assert.equal(evaluateQuota({ used: 5_000, quota: null, rule: "PAUSAR", paused: false }).blocked, false);
  assert.equal(evaluateQuota({ used: 999, quota: 1_000, rule: "PAUSAR", paused: false }).blocked, false);
  const r = evaluateQuota({ used: 1_000, quota: 1_000, rule: "PAUSAR", paused: false });
  assert.equal(r.blocked, true);
  assert.equal(r.reason, "CUOTA_AGOTADA");
});

test("la pausa manual bloquea siempre", () => {
  const r = evaluateQuota({ used: 0, quota: null, rule: "AVISAR", paused: true });
  assert.equal(r.blocked, true);
  assert.equal(r.reason, "PAUSA_MANUAL");
});

test("niveles ok / aviso / excedida segun el umbral", () => {
  assert.equal(evaluateQuota({ used: 790, quota: 1_000, rule: "AVISAR", paused: false }).level, "ok");
  assert.equal(evaluateQuota({ used: 800, quota: 1_000, rule: "AVISAR", paused: false }).level, "aviso");
  assert.equal(evaluateQuota({ used: 900, quota: 1_000, rule: "AVISAR", paused: false, warnThresholdPct: 95 }).level, "ok");
  assert.equal(evaluateQuota({ used: 1_000, quota: 1_000, rule: "AVISAR", paused: false }).level, "excedida");
  assert.equal(evaluateQuota({ used: 500, quota: 1_000, rule: "AVISAR", paused: false }).overageTokens, 0);
});

test("el error de cuota tiene codigo, estado 429 y mensaje claro", () => {
  const e = new AiQuotaExceededError("PAUSA_MANUAL");
  assert.equal(e.code, "AI_QUOTA_PAUSED");
  assert.equal(e.status, 429);
  assert.match(e.message, /pausada/);
  assert.ok(isAiQuotaExceededError(e));
  assert.equal(isAiQuotaExceededError(new Error("otro")), false);
});

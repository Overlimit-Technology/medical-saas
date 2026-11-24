// Ejecutar: npm run test:gestion
// withAiMetering con proveedor y almacen falsos: no toca la base ni servicios externos.
import assert from "node:assert/strict";
import test from "node:test";
import { withAiMetering, type MeteringDeps, type MeteringPolicy, type MeteringRecord } from "../src/server/ai/metering";
import { AiQuotaExceededError } from "../src/server/ai/quota";
import { getAiProvider } from "../src/server/ai";
import type { AiJsonResponse, AiProvider } from "../src/server/ai/types";

const usage = { promptTokens: 100, outputTokens: 40, thoughtsTokens: 10, totalTokens: 150 };

function fakeProvider(behavior: "ok" | "fail" | "noUsage" = "ok"): AiProvider & { calls: number } {
  const p = {
    calls: 0,
    async generateJson(): Promise<AiJsonResponse> {
      p.calls += 1;
      if (behavior === "fail") throw new Error("Gemini respondio 500: boom");
      return { json: "{}", provider: "gemini", model: "gemini-fake", simulated: false, ...(behavior === "noUsage" ? {} : { usage }) };
    },
    async generateJsonFromAudio(): Promise<AiJsonResponse> {
      p.calls += 1;
      return { json: "{}", provider: "gemini", model: "gemini-fake", simulated: false, usage };
    },
  };
  return p;
}

function fakeDeps(policy: MeteringPolicy | null | Error, recordFails = false) {
  const rows: MeteringRecord[] = [];
  const deps: MeteringDeps = {
    async getPolicy() {
      if (policy instanceof Error) throw policy;
      return policy;
    },
    async record(row) {
      if (recordFails) throw new Error("base caida");
      rows.push(row);
    },
    now: () => new Date("2026-11-24T15:00:00Z"),
  };
  return { deps, rows };
}

const allow: MeteringPolicy = { blocked: false, reason: null, prices: { inputUsdPerMillion: 1, outputUsdPerMillion: 4 } };
const ctx = { clinicId: "clinic_1", userId: "user_1", feature: "EVOLUTION_DRAFT" as const };

// Silencia los console.error esperados de los casos de error.
const quiet = async (fn: () => Promise<void>) => {
  const original = console.error;
  console.error = () => {};
  try {
    await fn();
  } finally {
    console.error = original;
  }
};

test("registra tokens, funcion, usuario y costo estimado", async () => {
  const { deps, rows } = fakeDeps(allow);
  const res = await withAiMetering(fakeProvider(), ctx, deps).generateJson({ system: "s", prompt: "p" });
  assert.equal(res.json, "{}");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].feature, "EVOLUTION_DRAFT");
  assert.equal(rows[0].clinicId, "clinic_1");
  assert.equal(rows[0].userId, "user_1");
  assert.deepEqual(rows[0].usage, usage);
  assert.equal(rows[0].success, true);
  // 100 * 1 + (40 + 10) * 4 = 300 por millon
  assert.equal(rows[0].estimatedCostUsd, 0.0003);
});

test("sin usageMetadata registra la llamada sin tokens", async () => {
  const { deps, rows } = fakeDeps(allow);
  await withAiMetering(fakeProvider("noUsage"), ctx, deps).generateJson({ system: "s", prompt: "p" });
  assert.equal(rows[0].usage, undefined);
  assert.equal(rows[0].estimatedCostUsd, null);
});

test("el error del proveedor se relanza intacto y queda success=false", async () => {
  const { deps, rows } = fakeDeps(allow);
  await assert.rejects(withAiMetering(fakeProvider("fail"), ctx, deps).generateJson({ system: "s", prompt: "p" }), (e: Error) => {
    assert.equal(e.message, "Gemini respondio 500: boom");
    return true;
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].success, false);
});

test("si el registro falla, la respuesta igual llega", async () => {
  await quiet(async () => {
    const { deps } = fakeDeps(allow, true);
    const res = await withAiMetering(fakeProvider(), ctx, deps).generateJson({ system: "s", prompt: "p" });
    assert.equal(res.model, "gemini-fake");
  });
});

test("si revisar la cuota falla, se permite la llamada (fail-open)", async () => {
  await quiet(async () => {
    const { deps, rows } = fakeDeps(new Error("ECONNREFUSED"));
    const provider = fakeProvider();
    const res = await withAiMetering(provider, ctx, deps).generateJson({ system: "s", prompt: "p" });
    assert.equal(res.json, "{}");
    assert.equal(provider.calls, 1);
    assert.equal(rows[0].success, true);
  });
});

test("bloqueo: registra blocked=true, no llama al proveedor y lanza AiQuotaExceededError", async () => {
  const { deps, rows } = fakeDeps({ blocked: true, reason: "PAUSA_MANUAL", prices: allow.prices });
  const provider = fakeProvider();
  await assert.rejects(withAiMetering(provider, ctx, deps).generateJsonFromAudio({ system: "s", prompt: "p", audio: { mimeType: "audio/webm", base64: "" } }), (e: unknown) => {
    assert.ok(e instanceof AiQuotaExceededError);
    assert.equal((e as AiQuotaExceededError).code, "AI_QUOTA_PAUSED");
    return true;
  });
  assert.equal(provider.calls, 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].blocked, true);
});

test("sin clinica (clinicId null) no revisa cuota pero registra", async () => {
  let asked = false;
  const { deps, rows } = fakeDeps(allow);
  deps.getPolicy = async () => {
    asked = true;
    return allow;
  };
  await withAiMetering(fakeProvider(), { clinicId: null, feature: "OTHER" }, deps).generateJson({ system: "s", prompt: "p" });
  assert.equal(asked, false);
  assert.equal(rows.length, 1);
});

test("getAiProvider() sin ctx devuelve el proveedor tal cual (no se envuelve)", async () => {
  const previous = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "mock";
  try {
    const provider = getAiProvider();
    assert.equal(provider.constructor.name, "MockProvider");
    const res = await provider.generateJson({ system: "sistema", prompt: "hola" });
    assert.equal(res.simulated, true);
    assert.ok(res.usage && res.usage.totalTokens > 0, "el simulado devuelve un uso estimado");
    // Con ctx se envuelve (otro objeto, mismo contrato).
    assert.notEqual(getAiProvider(ctx).constructor.name, "MockProvider");
  } finally {
    if (previous === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = previous;
  }
});

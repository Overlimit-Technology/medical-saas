// Ejecutar: npm run test:gestion
// GeminiProvider con fetch falso: lee usageMetadata. No llama a Google.
import assert from "node:assert/strict";
import test from "node:test";
import { GeminiProvider, mapGeminiUsage } from "../src/server/ai/providers/gemini";

function withFakeFetch(body: unknown, fn: () => Promise<void>, status = 200) {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
  return fn().finally(() => {
    globalThis.fetch = original;
  });
}

const candidates = [{ content: { parts: [{ text: '{"ok":true}' }] } }];

test("usage se mapea desde usageMetadata", async () => {
  await withFakeFetch(
    { candidates, usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 5, totalTokenCount: 155 } },
    async () => {
      const res = await new GeminiProvider("clave-falsa", "modelo-falso").generateJson({ system: "s", prompt: "p" });
      assert.equal(res.json, '{"ok":true}');
      assert.deepEqual(res.usage, { promptTokens: 120, outputTokens: 30, thoughtsTokens: 5, totalTokens: 155 });
      assert.equal(res.model, "modelo-falso");
    }
  );
});

test("sin usageMetadata, usage queda undefined", async () => {
  await withFakeFetch({ candidates }, async () => {
    const res = await new GeminiProvider("clave-falsa", "modelo-falso").generateJson({ system: "s", prompt: "p" });
    assert.equal(res.usage, undefined);
  });
});

test("los errores de Gemini no cambian", async () => {
  await withFakeFetch(
    { error: { message: "cuota" } },
    async () => {
      await assert.rejects(new GeminiProvider("k", "m").generateJson({ system: "s", prompt: "p" }), /limite gratuito/);
    },
    429
  );
});

test("mapGeminiUsage: total faltante se suma; valores raros quedan en 0", () => {
  assert.deepEqual(mapGeminiUsage({ promptTokenCount: 10, candidatesTokenCount: 5 }), {
    promptTokens: 10,
    outputTokens: 5,
    thoughtsTokens: 0,
    totalTokens: 15,
  });
  assert.deepEqual(mapGeminiUsage({ promptTokenCount: -3, candidatesTokenCount: Number.NaN, totalTokenCount: 7 }), {
    promptTokens: 0,
    outputTokens: 0,
    thoughtsTokens: 0,
    totalTokens: 7,
  });
  assert.equal(mapGeminiUsage(undefined), undefined);
});

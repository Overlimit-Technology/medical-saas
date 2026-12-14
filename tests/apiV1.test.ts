// F-062 · Llaves y parámetros de la API (sin base).
// Ejecutar: npm run test:api
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateApiKey, hashApiKey } from "../src/server/api/ApiKeyService";
import { isoParam, page, pageParams } from "../src/server/api/v1";
import { API_KEY_PATTERN, isApiScope } from "../src/lib/api/scopes";

test("la llave tiene el formato esperado, es distinta cada vez y se guarda solo su hash", () => {
  const a = generateApiKey();
  const b = generateApiKey();
  assert.match(a.key, API_KEY_PATTERN);
  assert.notEqual(a.key, b.key);
  assert.equal(a.prefix, a.key.slice(0, 10));
  assert.equal(a.hash, hashApiKey(a.key));
  assert.equal(a.hash.length, 64);
  assert.ok(!a.hash.includes(a.key.slice(3)));
});

test("permisos conocidos", () => {
  assert.equal(isApiScope("patients:read"), true);
  assert.equal(isApiScope("patients:write"), false);
});

test("paginación: límite 1..200 y cursor seguro", () => {
  assert.deepEqual(pageParams(new URL("https://x/a")), { limit: 100, cursor: null });
  assert.deepEqual(pageParams(new URL("https://x/a?limit=5&cursor=abc_1")), { limit: 5, cursor: "abc_1" });
  for (const bad of ["limit=0", "limit=201", "limit=2.5", "cursor=a;drop"]) assert.throws(() => pageParams(new URL(`https://x/a?${bad}`)), /limit|cursor/);
  const p = page([{ id: "a" }, { id: "b" }, { id: "c" }], 2);
  assert.deepEqual(p, { data: [{ id: "a" }, { id: "b" }], nextCursor: "b" });
  assert.deepEqual(page([{ id: "a" }], 2), { data: [{ id: "a" }], nextCursor: null });
});

test("fechas ISO", () => {
  assert.equal(isoParam(new URL("https://x/a"), "from"), null);
  assert.equal(isoParam(new URL("https://x/a?from=2026-12-14T00:00:00-03:00"), "from")?.toISOString(), "2026-12-14T03:00:00.000Z");
  assert.throws(() => isoParam(new URL("https://x/a?from=ayer"), "from"), /ISO/);
});

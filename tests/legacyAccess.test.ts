import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { legacyDecision } from "../src/lib/auth/legacyAccess";

test("sin LEGACY_SOFTWARE_URL la cuenta antigua entra y se advierte", () => {
  assert.deepEqual(legacyDecision({ usesNewPlatform: false }, undefined), { kind: "warn" });
  assert.deepEqual(legacyDecision({ usesNewPlatform: false }, "  "), { kind: "warn" });
});

test("con LEGACY_SOFTWARE_URL la cuenta antigua se va al software antiguo", () => {
  assert.deepEqual(legacyDecision({ usesNewPlatform: false }, "https://antiguo.example.cl"), {
    kind: "redirect",
    url: "https://antiguo.example.cl",
  });
});

test("cuentas nuevas, super-admin y sin sesión no se tocan", () => {
  assert.deepEqual(legacyDecision({ usesNewPlatform: true }, "https://x.cl"), { kind: "none" });
  assert.deepEqual(legacyDecision({ usesNewPlatform: false, isSuperAdmin: true }, "https://x.cl"), { kind: "none" });
  assert.deepEqual(legacyDecision(null, "https://x.cl"), { kind: "none" });
});

test("la maqueta /legacy-access ya no existe", () => {
  assert.equal(existsSync("src/app/legacy-access/page.tsx"), false);
  assert.equal(existsSync("src/presentation/legacy/LegacyPortalMock.tsx"), false);
});

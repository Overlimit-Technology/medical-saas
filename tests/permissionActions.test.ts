import test from "node:test";
import assert from "node:assert/strict";
import { canPerform, normalizeActions } from "../src/lib/permissions";

test("sin mapa de acciones, un módulo concedido puede todo (compatibilidad)", () => {
  const u = { role: "SECRETARY", permissions: ["PATIENTS"], actions: null };
  assert.equal(canPerform(u, "PATIENTS", "delete"), true);
  assert.equal(canPerform(u, "PATIENTS", "export"), true);
});

test("sin el permiso del módulo no puede nada, ni ver", () => {
  const u = { role: "SECRETARY", permissions: ["AGENDA"], actions: null };
  assert.equal(canPerform(u, "PATIENTS", "view"), false);
  assert.equal(canPerform(u, "PATIENTS", "create"), false);
});

test("con mapa, solo las acciones marcadas", () => {
  const u = { role: "SECRETARY", permissions: ["PATIENTS", "AGENDA"], actions: { PATIENTS: ["create", "edit"], AGENDA: [] } };
  assert.equal(canPerform(u, "PATIENTS", "create"), true);
  assert.equal(canPerform(u, "PATIENTS", "delete"), false);
  assert.equal(canPerform(u, "PATIENTS", "view"), true);
  assert.equal(canPerform(u, "AGENDA", "edit"), false);
  assert.equal(canPerform(u, "AGENDA", "view"), true);
});

test("ADMIN y superadmin pueden todo", () => {
  assert.equal(canPerform({ role: "ADMIN", permissions: [], actions: { CAJA: [] } }, "CAJA", "delete"), true);
  assert.equal(canPerform({ role: "SECRETARY", permissions: [], isSuperAdmin: true }, "CAJA", "export"), true);
});

test("normalizeActions descarta claves y acciones inválidas y 'view' explícito", () => {
  assert.deepEqual(normalizeActions({ PATIENTS: ["view", "edit", "nope"], FOO: ["create"] }), { PATIENTS: ["edit"] });
  assert.equal(normalizeActions("x"), null);
  assert.equal(normalizeActions(null), null);
});

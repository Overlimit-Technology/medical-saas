// A-01: requireRole con 3 argumentos (rol + roles permitidos + permiso).
// Antes de f5b4b84, si se pasaba un permiso, requireRole ignoraba la lista de roles y
// hasPermission devolvía true para cualquier rol: un Profesional sin permisos pasaba
// controles como requireRole(session, ["ADMIN"], "USERS"). Estas pruebas fallan con esa versión.
import assert from "node:assert/strict";
import test from "node:test";
import { requireRole } from "../src/server/auth/requireRole";

const doctorSinPermisos = { role: "DOCTOR", permissions: [] as string[] };
const secretariaConUsers = { role: "SECRETARY", permissions: ["USERS"] };

test("rol fuera de la lista y sin el permiso: se niega", () => {
  assert.throws(() => requireRole(doctorSinPermisos, ["ADMIN"], "USERS"), /Acceso denegado/);
});

test("rol fuera de la lista con el permiso concedido: pasa", () => {
  assert.doesNotThrow(() => requireRole(secretariaConUsers, ["ADMIN"], "USERS"));
});

test("rol en la lista: pasa aunque no tenga permisos", () => {
  assert.doesNotThrow(() => requireRole({ role: "ADMIN", permissions: [] }, ["ADMIN"], "USERS"));
});

test("con varios permisos basta uno concedido", () => {
  assert.doesNotThrow(() => requireRole({ role: "DOCTOR", permissions: ["CLINICAL_VISITS"] }, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]));
  assert.throws(() => requireRole({ role: "DOCTOR", permissions: ["AGENDA"] }, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]));
});

test("solo con el rol como texto (2 argumentos): no hay permisos que sumen", () => {
  assert.throws(() => requireRole("DOCTOR", ["ADMIN"]));
  assert.doesNotThrow(() => requireRole("ADMIN", ["ADMIN"]));
});

test("super admin pasa por permiso aunque su rol no esté en la lista", () => {
  assert.doesNotThrow(() => requireRole({ role: "SECRETARY", isSuperAdmin: true, permissions: [] }, ["ADMIN"], "USERS"));
});

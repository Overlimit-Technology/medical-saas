// Ejecutar: npm run test:gestion
import assert from "node:assert/strict";
import test from "node:test";
import { foldSearchText, normalizeRutQuery, permissionModuleRows } from "../src/server/super-admin/gestion/clientsCalc";
import { formatPeriodLabel } from "../src/server/super-admin/gestion/billingCalc";
import { PLATFORM_MODULES } from "../src/presentation/superadmin/platformConstants";

test("modulos: un administrador sin permisos explicitos activa todos los modulos", () => {
  const rows = permissionModuleRows([{ role: "ADMIN", permissions: [] }]);
  assert.equal(rows.length, PLATFORM_MODULES.length);
  for (const row of rows) {
    assert.equal(row.state, "ACTIVO", row.key);
    assert.equal(row.source, "Administrador (todos los módulos)");
  }
});

test("modulos: cuenta administradores y usuarios con permiso, y desactiva los modulos sin nadie", () => {
  const [first, second] = PLATFORM_MODULES;
  const withAdmins = permissionModuleRows([
    { role: "ADMIN", permissions: [] },
    { role: "ADMIN", permissions: [] },
    { role: "DOCTOR", permissions: [first.key] },
  ]);
  assert.equal(withAdmins.find((r) => r.key === first.key)?.source, "2 administradores (todos los módulos) + permiso de 1 usuario");
  assert.equal(withAdmins.find((r) => r.key === second.key)?.source, "2 administradores (todos los módulos)");

  const noAdmin = permissionModuleRows([
    { role: "DOCTOR", permissions: [first.key] },
    { role: "SECRETARY", permissions: [first.key] },
  ]);
  const a = noAdmin.find((r) => r.key === first.key);
  assert.equal(a?.state, "ACTIVO");
  assert.equal(a?.source, "Permiso de 2 usuarios");
  const b = noAdmin.find((r) => r.key === second.key);
  assert.equal(b?.state, "DESACTIVADO");
  assert.equal(b?.source, "Ningún usuario con permiso");
});

test("busqueda: quita tildes y mayusculas", () => {
  assert.equal(foldSearchText("  Chillán "), "chillan");
  assert.equal(foldSearchText("CONCEPCIÓN"), "concepcion");
  assert.equal(foldSearchText("Viña del Mar"), "vina del mar");
});

test("busqueda: RUT sin puntos ni guion, y texto que no es RUT queda vacio", () => {
  assert.equal(normalizeRutQuery("76.555.444-3"), "765554443");
  assert.equal(normalizeRutQuery("765554443"), "765554443");
  assert.equal(normalizeRutQuery("12.345.678-K"), "12345678k");
  assert.equal(normalizeRutQuery("76.555"), "76555");
  assert.equal(normalizeRutQuery("Chillán"), "");
  assert.equal(normalizeRutQuery(""), "");
});

test("periodo legible para el registro de actividad", () => {
  assert.equal(formatPeriodLabel("2026-12"), "dic 2026");
  assert.equal(formatPeriodLabel(null), "—");
  assert.equal(formatPeriodLabel("raro"), "raro");
});

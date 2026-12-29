// Cambio de sede en otra pestaña: qué pedidos dicen su sede y cuándo se rechazan. Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { clinicMismatch, saysClinic } from "../src/lib/auth/tabClinic";

test("solo los guardados dicen de qué sede es la pantalla", () => {
  assert.equal(saysClinic("POST", "/api/clinical-records"), true);
  assert.equal(saysClinic("patch", "/api/appointments/1"), true);
  assert.equal(saysClinic("DELETE", "/api/menu"), true);
  assert.equal(saysClinic("GET", "/api/appointments"), false);
  assert.equal(saysClinic("POST", "/reservar/x"), false);
});

test("entrar, elegir sede y los avisos de fondo no se bloquean", () => {
  for (const path of ["/api/auth/session", "/api/auth/login", "/api/clinics/select", "/api/avisos/al-dia", "/api/monitoring/client-error"]) assert.equal(saysClinic("POST", path), false, path);
});

test("se rechaza solo si la pantalla dice otra sede", () => {
  assert.equal(clinicMismatch("a", "b"), true);
  assert.equal(clinicMismatch("a", "a"), false);
  assert.equal(clinicMismatch(null, "a"), false, "integraciones y pantallas sin sede siguen igual");
});

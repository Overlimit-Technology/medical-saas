// A-N1: reglas de acceso por ruta (src/lib/navigation.ts). Antes de la sesión 4 no existían:
// pantallas como /dictado, /mis-boletas o el panel de la sede se abrían escribiendo la URL.
import assert from "node:assert/strict";
import test from "node:test";
import { canAccessRoute, modulesFor } from "../src/lib/navigation";

const secretaria = { role: "SECRETARY", permissions: ["AGENDA", "PATIENTS", "CHAT", "CHAT_META", "LEADS", "USERS"] };
const profesional = { role: "DOCTOR", permissions: ["AGENDA", "CLINICAL_VISITS", "CHAT", "TREATMENTS"] };
const admin = { role: "ADMIN", permissions: [] as string[] };
const contador = { role: "SECRETARY", permissions: [] as string[] };

test("la Secretaria no entra al dictado, a las boletas del profesional ni a liquidaciones", () => {
  assert.equal(canAccessRoute("/dictado", secretaria), false);
  assert.equal(canAccessRoute("/mis-boletas", secretaria), false);
  assert.equal(canAccessRoute("/liquidaciones", secretaria), false);
  assert.equal(canAccessRoute("/configuracion/sede", secretaria), false);
});

test("el Profesional no entra a la caja, a la lista de pacientes, al equipo ni al panel de la sede", () => {
  for (const path of ["/caja", "/pacientes", "/equipo", "/vacaciones", "/configuracion/sede", "/seguimiento", "/interesados"]) {
    assert.equal(canAccessRoute(path, profesional), false, path);
  }
});

test("el Profesional sí entra a lo suyo (incluida la ficha de un paciente, QA sesión 10)", () => {
  for (const path of ["/inicio", "/agenda", "/atenciones", "/atenciones/cita-1", "/pacientes/abc", "/dictado", "/mis-boletas", "/configuracion/tratamientos", "/plantillas"]) {
    assert.equal(canAccessRoute(path, profesional), true, path);
  }
});

test("la secretaria no entra a la consola de una atención (datos clínicos) ni a la lista de atenciones", () => {
  assert.equal(canAccessRoute("/atenciones/cita-1", secretaria), false); // sesión 6: datos clínicos
  assert.equal(canAccessRoute("/atenciones", secretaria), false);
});

test("el Administrador entra a todo lo de su sede", () => {
  for (const path of ["/caja", "/pacientes", "/equipo", "/liquidaciones", "/configuracion/sede", "/configuracion/boxes", "/seguimiento"]) {
    assert.equal(canAccessRoute(path, admin), true, path);
  }
});

test("alguien sin permisos solo ve el Inicio, el chat y su configuración", () => {
  // Sesión 8: Tareas exige el permiso TAREAS (el traspaso se lo dio a todos los usuarios existentes).
  assert.deepEqual(modulesFor(contador).map((m) => m.key), ["inicio", "chat"]);
  assert.deepEqual(modulesFor({ ...contador, permissions: ["TAREAS"] }).map((m) => m.key), ["inicio", "tareas", "chat"]);
  assert.equal(canAccessRoute("/agenda", contador), false);
  assert.equal(canAccessRoute("/configuracion", contador), true);
});

test("el menú y las rutas dicen lo mismo: todo ítem visible se puede abrir", () => {
  for (const ctx of [secretaria, profesional, admin, contador]) {
    for (const m of modulesFor(ctx)) {
      assert.notEqual(canAccessRoute(m.href, ctx), false, `${ctx.role} ve ${m.href} en el menú pero no puede abrirlo`);
    }
  }
});

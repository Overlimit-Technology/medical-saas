// A-N1: reglas de acceso por ruta (src/lib/navigation.ts). Antes de la sesión 4 no existían:
// pantallas como /dictado, /mis-boletas o el panel de la sede se abrían escribiendo la URL.
import assert from "node:assert/strict";
import test from "node:test";
import { canAccessRoute, crmSectionsFor, modulesFor, workspaceForPath } from "../src/lib/navigation";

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
  for (const path of ["/caja", "/pacientes", "/equipo", "/vacaciones", "/configuracion/sede", "/seguimiento", "/interesados", "/crm", "/crm/interesados", "/crm/contactos", "/crm/conversaciones"]) {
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
  // Eventos se muestra a todos. Eventos adversos no va en el menú (se fija si la clínica lo usa), pero cualquiera puede abrirlo (GC06).
  assert.deepEqual(modulesFor(contador).map((m) => m.key), ["inicio", "eventos", "chat"]);
  assert.deepEqual(modulesFor({ ...contador, permissions: ["TAREAS"] }).map((m) => m.key), ["inicio", "eventos", "tareas", "chat"]);
  assert.equal(canAccessRoute("/eventos-adversos", contador), true);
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

test("el CRM es otro menú: Interesados y Conversaciones salen de la Clínica y viven en el CRM", () => {
  const ws = (ctx: Parameters<typeof modulesFor>[0], w: string) => modulesFor(ctx).filter((m) => m.workspace === w).map((m) => m.key);
  assert.deepEqual(ws(secretaria, "crm"), ["crmInicio", "mensajes", "interesados", "contactos", "campanas", "reputacion", "crmReportes", "captacion"]);
  assert.ok(!ws(secretaria, "clinica").includes("interesados") && !ws(secretaria, "clinica").includes("mensajes"));
  // Seguimiento no es una sección aparte: es una pestaña de Interesados (D-153).
  assert.deepEqual(ws({ ...secretaria, permissions: [...secretaria.permissions, "TAREAS"] }, "crm"), ["crmInicio", "mensajes", "interesados", "contactos", "campanas", "reputacion", "crmReportes", "captacion"]);
  // Si el perfil oculta todas sus secciones del CRM, tampoco queda el inicio del CRM.
  assert.deepEqual(crmSectionsFor({ ...secretaria, hiddenModules: ["mensajes", "interesados", "contactos", "campanas", "reputacion", "captacion", "crmReportes"] }), []);
  // Quien no atiende interesados ni mensajes no tiene CRM (aunque tenga Tareas o Pacientes).
  assert.deepEqual(crmSectionsFor({ role: "SECRETARY", permissions: ["TAREAS", "PATIENTS"] }), []);
  assert.deepEqual(crmSectionsFor(profesional), []);
});

test("/crm abre con Interesados o Mensajes, y cada sección pide su propio permiso", () => {
  assert.equal(canAccessRoute("/crm", secretaria), true);
  assert.equal(canAccessRoute("/crm", admin), true);
  assert.equal(canAccessRoute("/crm", { ...contador, permissions: ["TAREAS", "PATIENTS"] }), false);
  const soloLeads = { role: "SECRETARY", permissions: ["LEADS"] };
  assert.equal(canAccessRoute("/crm/interesados", soloLeads), true);
  assert.equal(canAccessRoute("/crm/contactos", soloLeads), true);
  assert.equal(canAccessRoute("/crm/conversaciones", soloLeads), false);
  // Fase 3: Captación con Interesados; Automatizaciones solo administración (los pasos van a su nombre).
  assert.equal(canAccessRoute("/crm/captacion", soloLeads), true);
  assert.equal(canAccessRoute("/crm/automatizaciones", soloLeads), false);
  assert.equal(canAccessRoute("/crm/automatizaciones", admin), true);
  assert.equal(canAccessRoute("/crm/reportes", soloLeads), true);
  assert.equal(canAccessRoute("/crm/ajustes", soloLeads), false);
  // /crm/seguimiento solo redirige a Interesados > Seguimiento: pide lo mismo que Interesados.
  assert.equal(canAccessRoute("/crm/seguimiento", soloLeads), true);
  assert.equal(canAccessRoute("/crm/seguimiento", { role: "SECRETARY", permissions: ["TAREAS"] }), false);
});

test("el espacio de trabajo sale de la ruta", () => {
  for (const path of ["/crm", "/crm/interesados", "/crm/contactos", "/crm/seguimiento"]) assert.equal(workspaceForPath(path), "crm", path);
  for (const path of ["/inicio", "/agenda", "/tareas", "/crmx", "/pacientes/abc"]) assert.equal(workspaceForPath(path), "clinica", path);
});

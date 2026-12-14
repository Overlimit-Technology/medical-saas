// Sesión 8: lógica pura de perfiles personalizados (asistente, plantillas y mínimo legal).
import assert from "node:assert/strict";
import test from "node:test";
import { enforceLegalMinimum, previewMenu, proposeFromTemplate, proposeProfile, TEMPLATES } from "../src/lib/profiles";

test("Contador: sin acceso clínico, sin agenda ni pacientes; Inicio de finanzas", () => {
  const p = proposeFromTemplate("CONTADOR");
  assert.equal(p.baseRole, "SECRETARY");
  assert.equal(p.homeVariant, "finanzas");
  for (const forbidden of ["CLINICAL_VISITS", "AGENDA", "PATIENTS", "SEGUIMIENTO"]) assert.equal(p.permissions.includes(forbidden as never), false, forbidden);
  for (const needed of ["CAJA", "LIQUIDACIONES", "REPORTES", "TAREAS"]) assert.equal(p.permissions.includes(needed as never), true, needed);
  assert.deepEqual(previewMenu(p).map((m) => m.key), ["inicio", "caja", "eventos", "eventosAdversos", "tareas", "chat", "reportes", "liquidaciones"]);
});

test("pedir información clínica sin atender pacientes: aviso y sin ficha clínica (mínimo legal)", () => {
  const p = proposeProfile({ name: "Coordinadora", atiende: false, clinica: true, pacientes: "no", dinero: "no", equipo: false });
  assert.equal(p.permissions.includes("CLINICAL_VISITS"), false);
  assert.equal(p.notices.some((n) => n.tone === "warning" && /20\.584/.test(n.text)), true);
});

test("quien atiende es Profesional de salud con ficha clínica, y se le avisa que queda registrado", () => {
  const p = proposeProfile({ name: "Kinesióloga", atiende: true, clinica: true, pacientes: "no", dinero: "no", equipo: false });
  assert.equal(p.baseRole, "DOCTOR");
  assert.equal(p.permissions.includes("CLINICAL_VISITS"), true);
  assert.equal(p.homeVariant, "profesional");
  assert.equal(p.notices.some((n) => /registrado/.test(n.text)), true);
});

test("la ficha clínica nunca queda en un rol que no sea Profesional, aunque se pida", () => {
  assert.deepEqual(enforceLegalMinimum("SECRETARY", ["CAJA", "CLINICAL_VISITS", "INVENTADO"]), ["CAJA"]);
  assert.deepEqual(enforceLegalMinimum("DOCTOR", ["CLINICAL_VISITS"]), ["CLINICAL_VISITS"]);
});

test("las 4 plantillas existen y ninguna administrativa trae ficha clínica", () => {
  assert.deepEqual(Object.keys(TEMPLATES).sort(), ["CONTADOR", "COORDINADOR", "MARKETING", "RECEPCION"]);
  for (const k of Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]) {
    assert.equal(proposeFromTemplate(k).permissions.includes("CLINICAL_VISITS"), false, k);
  }
  assert.deepEqual(proposeFromTemplate("MARKETING").permissions.sort(), ["CHAT", "CHAT_META", "LEADS", "TAREAS"]);
});

test("ocultar un módulo lo saca del menú pero nunca el Inicio", () => {
  const p = proposeFromTemplate("RECEPCION");
  const menu = previewMenu({ ...p, hiddenModules: ["interesados", "inicio"] }).map((m) => m.key);
  assert.equal(menu.includes("interesados"), false);
  assert.equal(menu[0], "inicio");
});

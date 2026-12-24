// Configuración única: cada ajuste una sola vez, a 2 clics, y los enlaces antiguos siguen llegando.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { canAccessRoute, modulesFor } from "../src/lib/navigation";
import { sharedSettings } from "../src/lib/settings/access";
import { ELSEWHERE, LEGACY_CRM_SECTIONS, PANEL_SLUGS, SETTING_GROUPS, SETTINGS, legacySettingHref, settingForSlug } from "../src/lib/settings/catalog";
import { setupSteps } from "../src/lib/settings/setup";

const admin = { role: "ADMIN", permissions: [] as string[] };
const all = [...SETTINGS, ...ELSEWHERE];
const uniq = (xs: string[]) => new Set(xs).size === xs.length;

test("cada ajuste está una sola vez y en una de las 7 categorías", () => {
  assert.equal(SETTING_GROUPS.length, 7);
  assert.ok(uniq(all.map((s) => s.id)) && uniq(all.map((s) => s.title)) && uniq(all.map((s) => s.href)));
  for (const g of SETTING_GROUPS) assert.ok(SETTINGS.some((s) => s.group === g), g);
});

test("cada ajuste tiene una pantalla real que Administración puede abrir (2 clics, sin portada intermedia)", () => {
  for (const s of all) {
    const path = s.href.split("?")[0];
    const slug = path.replace("/configuracion/", "");
    assert.ok((PANEL_SLUGS as readonly string[]).includes(slug) || existsSync(`src/app/(app)${path}/page.tsx`), `${s.title}: falta ${path}`);
    assert.notEqual(canAccessRoute(path, admin), false, path);
    assert.notEqual(path, "/configuracion");
    if (existsSync(`src/app/(app)${path}/page.tsx`)) assert.ok(!/^\s*redirect\(/m.test(readFileSync(`src/app/(app)${path}/page.tsx`, "utf8").replace(/if \([^\n]*redirect\([^\n]*/g, "")), `${s.title} solo redirige`);
  }
  for (const slug of PANEL_SLUGS) assert.ok(settingForSlug(slug), slug);
});

test("los ajustes de la sede son solo de Administración", () => {
  const recepcion = { role: "SECRETARY", permissions: ["AGENDA", "LEADS", "CHAT_META", "BOXES", "TREATMENTS"] };
  for (const slug of PANEL_SLUGS) assert.equal(canAccessRoute(`/configuracion/${slug}`, recepcion), false, slug);
});

test("quien no administra ve solo ajustes que puede abrir", () => {
  const ids = (role: string, permissions: string[]) => {
    const ctx = { role, permissions };
    const s = sharedSettings(ctx);
    const list = [...s.settings, ...s.elsewhere];
    for (const d of list) assert.equal(canAccessRoute(d.href.split("?")[0], ctx), true, `${d.title} es un botón muerto`);
    return list.map((d) => d.id).sort();
  };
  assert.deepEqual(ids("SECRETARY", ["AGENDA", "PATIENTS", "CAJA", "LEADS"]), []);
  assert.deepEqual(ids("SECRETARY", ["USERS", "TREATMENTS", "BOXES"]), ["boxes", "resources", "team-vacations", "treatments", "users"]);
  assert.deepEqual(ids("DOCTOR", ["AGENDA", "CLINICAL_VISITS"]), ["forms"]);
  // Y tiene por dónde llegar: quien puede cambiar algo de la clínica ve «Configuración» en su menú.
  const menu = (role: string, permissions: string[]) => modulesFor({ role, permissions }).some((m) => m.key === "configuracion");
  assert.ok(menu("DOCTOR", ["AGENDA", "CLINICAL_VISITS"]) && menu("SECRETARY", ["TREATMENTS"]) && !menu("SECRETARY", ["AGENDA"]));
  for (const slug of ["personalizacion", "pagos", "plan", "historial"]) assert.equal(canAccessRoute(`/configuracion/${slug}`, { role: "SECRETARY", permissions: ["BOXES", "TREATMENTS"] }), false, slug);
});

test("sin palabras técnicas en títulos ni descripciones", () => {
  for (const s of all) assert.doesNotMatch(`${s.title} ${s.description}`, /pipeline|webhook|\bAPI\b|\blead|embudo|2FA|tag\b/i, s.title);
});

test("los enlaces antiguos llevan a un ajuste que existe", () => {
  const valid = new Set(all.map((s) => s.href));
  for (const q of [{ vista: "ia" }, { vista: "agenda" }, { vista: "seguridad" }, { vista: "comunicaciones" }, ...["mensajeria", "consentimiento", "crm", "reserva", "masivos", "contactabilidad"].map((tab) => ({ vista: "comunicaciones", tab })), { tab: "vacaciones" }]) {
    assert.ok(valid.has(legacySettingHref(q) ?? ""), JSON.stringify(q));
  }
  assert.equal(legacySettingHref({ ambito: "crm" }), "/configuracion");
  assert.equal(legacySettingHref({}), null);
  for (const [k, href] of Object.entries(LEGACY_CRM_SECTIONS)) assert.ok(valid.has(href) || href.startsWith("/crm/campanas"), k);
});

test("Equipos y mantención está en el menú de Administración", () => {
  assert.ok(modulesFor(admin).some((m) => m.key === "equipos"));
});

test("la guía marca cada paso solo cuando el dato existe", () => {
  const empty = { hasLogo: false, hasContact: false, boxes: 0, pricedTreatments: 0, professionals: 0, bookingEnabled: false, whatsappConnected: false, hasAppointments: false };
  assert.equal(setupSteps(empty).filter((s) => s.done).length, 0);
  assert.equal(setupSteps({ ...empty, hasLogo: true })[0].done, false, "logo sin datos de contacto no basta");
  assert.ok(setupSteps({ hasLogo: true, hasContact: true, boxes: 1, pricedTreatments: 1, professionals: 1, bookingEnabled: true, whatsappConnected: true, hasAppointments: true }).every((s) => s.done));
  for (const s of setupSteps(empty)) assert.notEqual(canAccessRoute(s.href, admin), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { canRunCampaigns, USER_PERMISSIONS } from "../src/lib/permissions";
import { canAccessRoute, modulesFor } from "../src/lib/navigation";
import { PERMISSION_HELP, roleFromPreset } from "../src/lib/profiles";

const marketing = roleFromPreset("MARKETING");
const persona = (permissions: string[], role = "SECRETARY") => ({ role, permissions, hiddenModules: [] as string[] });

test("Marketing trae puesto el permiso para enviar campañas y llega a Automatizaciones", () => {
  assert.ok(marketing.permissions.includes("CAMPANAS") && marketing.permissions.includes("LEADS"));
  assert.equal(canRunCampaigns({ role: marketing.baseRole, permissions: marketing.permissions }), true);
  assert.ok(modulesFor(persona(marketing.permissions)).some((m) => m.key === "automatizaciones"));
  assert.equal(canAccessRoute("/crm/automatizaciones", persona(marketing.permissions)), true);
});

test("Seguir interesados no alcanza para enviar campañas ni ver automatizaciones", () => {
  assert.equal(canRunCampaigns({ role: "SECRETARY", permissions: ["LEADS", "CHAT_META"] }), false);
  assert.equal(modulesFor(persona(["LEADS"])).some((m) => m.key === "automatizaciones"), false);
  assert.equal(canAccessRoute("/crm/automatizaciones", persona(["LEADS"])), false);
  assert.equal(canAccessRoute("/crm/campanas", persona(["LEADS"])), true);
});

test("Administración puede siempre; los demás cargos listos no lo traen", () => {
  assert.equal(canRunCampaigns({ role: "ADMIN", permissions: [] }), true);
  for (const key of ["RECEPCION", "COORDINADOR", "CONTADOR", "PROFESIONAL"] as const) assert.equal(roleFromPreset(key).permissions.includes("CAMPANAS"), false, key);
});

test("Cada permiso tiene su explicación", () => {
  for (const { key } of USER_PERMISSIONS) assert.ok(PERMISSION_HELP[key], key);
});

// P1 #6 · Catálogo honesto: nada se vende como disponible sin código que lo respalde.
// Cada funcionalidad o módulo de IA sin «soon» declara en `at` (src/lib/plans/catalog.ts) la pantalla
// o el endpoint que la implementa, y aquí se verifica que exista su page.tsx o route.ts.
// Ejecutar: npm run test:catalog
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AI_MODULES, AI_MODULE_KEYS, FEATURES } from "../src/lib/plans/catalog";

/** URL de cada pantalla y endpoint de src/app (sin grupos «(app)»). */
function appRoutes(): Set<string> {
  const routes = new Set<string>();
  const walk = (dir: string, url: string[]) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const seg = /^\(.*\)$/.test(entry.name) ? [] : [entry.name];
        walk(join(dir, entry.name), [...url, ...seg]);
      } else if (entry.name === "page.tsx" || entry.name === "route.ts") {
        routes.add("/" + url.join("/"));
      }
    }
  };
  walk("src/app", []);
  return routes;
}

const ROUTES = appRoutes();

function problemsFor(name: string, at: string[] | undefined): string[] {
  if (!at?.length) return [`${name}: se vende como disponible y no declara pantalla ni endpoint; márcala soon o agrega «at»`];
  return at.filter((r) => !ROUTES.has(r)).map((r) => `${name}: no existe la pantalla o endpoint ${r}`);
}

test("cada funcionalidad disponible declara una pantalla o endpoint que existe", () => {
  const problems = FEATURES.filter((f) => !f.soon).flatMap((f) => problemsFor(`${f.key} (${f.label})`, f.at));
  assert.deepEqual(problems, []);
});

test("cada módulo de IA disponible declara una pantalla o endpoint que existe", () => {
  const problems = AI_MODULE_KEYS.filter((k) => !AI_MODULES[k].soon).flatMap((k) => problemsFor(`ai:${k}`, AI_MODULES[k].at));
  assert.deepEqual(problems, []);
});

test("lo marcado «Próximamente» no declara implementación", () => {
  const contradictory = [
    ...FEATURES.filter((f) => f.soon && f.at?.length).map((f) => f.key),
    ...AI_MODULE_KEYS.filter((k) => AI_MODULES[k].soon && AI_MODULES[k].at?.length).map((k) => `ai:${k}`),
  ];
  assert.deepEqual(contradictory, [], "si ya está construida, quita soon");
});

test("el Agente IA del CRM no se vende (IA en pausa) y la receta con vademécum apunta a la emisión real (4.1)", () => {
  assert.equal(AI_MODULES.crm_agent.soon, true);
  const rx = FEATURES.find((f) => f.key === "prescriptions");
  assert.ok(rx);
  assert.match(String(rx.plus), /vademécum/i);
  assert.ok(rx.at?.includes("/api/patients/[id]/prescriptions"), "la fila apunta al endpoint que emite la receta");
  assert.doesNotMatch(String(rx.consulta), /vademécum/i, "en Consulta la receta se escribe a mano");
});

test("el verificador detecta una ruta inexistente", () => {
  assert.equal(problemsFor("x", ["/no-existe"]).length, 1);
  assert.equal(problemsFor("x", undefined).length, 1);
  assert.deepEqual(problemsFor("x", ["/agenda"]), []);
});

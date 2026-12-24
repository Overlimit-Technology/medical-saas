// Límites finos de cada cargo: solo se ofrece lo que el servidor aplica de verdad (no necesita base).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LIMITS, allowed, cleanLimits } from "../src/lib/accessLimits";
import { canPerform } from "../src/lib/permissions";

function code(dir: string): string {
  return readdirSync(dir, { withFileTypes: true })
    .map((e) => (e.isDirectory() ? code(join(dir, e.name)) : e.name.endsWith(".ts") ? readFileSync(join(dir, e.name), "utf8") : ""))
    .join("\n");
}
const server = code("src/app/api") + code("src/server");
const enforced = new Set(Array.from(server.matchAll(/(?:requireAction|canPerform)\(\s*[\w.]+,\s*"([A-Z_]+)",\s*"([a-z]+)"/g)).map((m) => `${m[1]}.${m[2]}`));
const offered = Object.entries(LIMITS).flatMap(([k, v]) => v!.actions.map(([a]) => `${k}.${a}`));

test("cada límite que se muestra lo revisa el servidor, y no falta ninguno por mostrar", () => {
  assert.deepEqual(offered.filter((x) => !enforced.has(x)), [], "se ofrecen casillas que no hacen nada");
  assert.deepEqual(Array.from(enforced).filter((x) => !offered.includes(x)), [], "el servidor revisa límites que no se pueden elegir");
});

test("solo se guardan los límites que quitan algo", () => {
  assert.equal(cleanLimits(["AGENDA"], null), null);
  assert.equal(cleanLimits(["AGENDA"], { AGENDA: ["create", "edit", "delete"] }), null);
  assert.deepEqual(cleanLimits(["AGENDA"], { AGENDA: ["create"] }), { AGENDA: ["create"] });
  assert.deepEqual(cleanLimits(["AGENDA"], { AGENDA: [] }), { AGENDA: [] });
  assert.equal(cleanLimits(["CAJA"], { AGENDA: ["create"] }), null, "sin el permiso, su límite no se guarda");
});

test("lo que se marca es lo que después se puede hacer", () => {
  const actions = cleanLimits(["AGENDA", "LEADS"], { AGENDA: ["create"] });
  const s = { role: "ASSISTANT", permissions: ["AGENDA", "LEADS"], actions };
  assert.deepEqual(allowed(actions, "AGENDA"), ["create"]);
  assert.equal(canPerform(s, "AGENDA", "create"), true);
  assert.equal(canPerform(s, "AGENDA", "delete"), false);
  assert.equal(canPerform(s, "LEADS", "delete"), true, "sin límites en esa parte, puede todo");
});

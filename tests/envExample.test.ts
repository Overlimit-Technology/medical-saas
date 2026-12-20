// 1.8: toda variable que lee el código está documentada en .env.example, y sin valores reales.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const IGNORED = new Set(["NODE_ENV", "VERCEL_ENV", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mjs|js)$/.test(name) ? [p] : [];
  });
}

function usedVars(): Set<string> {
  const found = new Set<string>();
  const patterns = [/process\.env\.([A-Z][A-Z0-9_]+)/g, /process\.env\[["']([A-Z][A-Z0-9_]+)["']\]/g, /\b(?:intEnv|flag|readEnv|env)\(["']([A-Z][A-Z0-9_]+)["']/g];
  for (const file of [...files("src"), ...files("scripts")]) {
    const text = readFileSync(file, "utf8");
    for (const rx of patterns) Array.from(text.matchAll(rx)).forEach((m) => found.add(m[1]));
  }
  IGNORED.forEach((k) => found.delete(k));
  return found;
}

const example = readFileSync(".env.example", "utf8");
const declared = new Set(Array.from(example.matchAll(/^([A-Z][A-Z0-9_]+)=/gm), (m) => m[1]));

test("cada variable que lee el código está en .env.example", () => {
  const missing = Array.from(usedVars()).filter((k) => !declared.has(k) && !example.includes(k)).sort();
  assert.deepEqual(missing, []);
});

test(".env.example no trae valores", () => {
  const withValue = example.split(/\r?\n/).filter((l) => /^[A-Z][A-Z0-9_]+=\S/.test(l));
  assert.deepEqual(withValue, []);
});

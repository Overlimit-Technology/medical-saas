// F-103 · Odontograma gráfico FDI (sin base).
// Ejecutar: npm run test:odontograma
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ODONTOGRAM_MAX_CHARS,
  clearTooth,
  emptyOdontogram,
  isPatientRight,
  odontogramCounts,
  parseOdontogram,
  rowsFor,
  serializeOdontogram,
  setToothNote,
  summarizeOdontogram,
  surfaceLabel,
  toggleStatus,
  toggleSurface,
} from "../src/lib/clinical/odontogram";

test("filas FDI en el orden del dibujo (derecha del paciente a la izquierda)", () => {
  const [up, low] = rowsFor("perm");
  assert.deepEqual(up.slice(0, 3), [18, 17, 16]);
  assert.deepEqual(up.slice(7, 9), [11, 21]);
  assert.equal(up.at(-1), 28);
  assert.deepEqual(low.slice(0, 2), [48, 47]);
  assert.equal(low.at(-1), 38);
  assert.deepEqual(rowsFor("temp")[0], [55, 54, 53, 52, 51, 61, 62, 63, 64, 65]);
  assert.equal(rowsFor("mixta").length, 4);
  assert.ok(isPatientRight(16) && isPatientRight(46) && !isPatientRight(26) && !isPatientRight(36));
});

test("nombre de las caras según la pieza", () => {
  assert.equal(surfaceLabel(11, "o"), "I");
  assert.equal(surfaceLabel(16, "o"), "O");
  assert.equal(surfaceLabel(16, "l"), "P");
  assert.equal(surfaceLabel(36, "l"), "L");
  assert.equal(surfaceLabel(53, "o"), "I");
});

test("marcar, desmarcar y estados que borran las caras", () => {
  let o = emptyOdontogram();
  o = toggleSurface(o, 16, "o", "caries");
  o = toggleSurface(o, 16, "m", "caries");
  o = toggleSurface(o, 16, "d", "resto");
  assert.deepEqual(o.t["16"].f, { o: "caries", m: "caries", d: "resto" });
  // Tocar de nuevo con la misma marca la quita; con otra, la reemplaza.
  o = toggleSurface(o, 16, "m", "caries");
  o = toggleSurface(o, 16, "o", "resto");
  assert.deepEqual(o.t["16"].f, { o: "resto", d: "resto" });
  o = toggleStatus(o, 16, "ausente");
  assert.equal(o.t["16"].f, undefined);
  assert.equal(toggleSurface(o, 16, "o", "caries"), o, "una pieza ausente no tiene caras");
  o = toggleStatus(o, 16, "ausente");
  assert.equal(o.t["16"], undefined, "sin nada registrado la pieza desaparece");
  assert.equal(toggleSurface(o, 19, "o", "caries"), o, "19 no existe en FDI");
});

test("resumen por pieza y conteos", () => {
  let o = emptyOdontogram();
  o = toggleSurface(o, 16, "o", "caries");
  o = toggleSurface(o, 16, "m", "caries");
  o = toggleSurface(o, 16, "d", "resto");
  o = toggleStatus(o, 21, "corona");
  o = toggleStatus(o, 36, "ausente");
  o = toggleStatus(o, 48, "extraer");
  o = setToothNote(o, 48, "Semiincluido");
  o = toggleStatus(o, 11, "endo");
  o = toggleSurface(o, 11, "o", "resto");
  const text = summarizeOdontogram(serializeOdontogram(o));
  assert.equal(text, ["11: endodoncia · restauración I", "16: caries O-M · restauración D", "21: corona", "36: ausente", "48: extracción indicada · Semiincluido"].join("\n"));
  assert.deepEqual(odontogramCounts(o), { caries: 1, restored: 3, missing: 1, extract: 1 });
  assert.equal(clearTooth(o, 16).t["16"], undefined);
});

test("lectura defensiva y tamaño máximo", () => {
  assert.deepEqual(parseOdontogram(""), emptyOdontogram());
  assert.deepEqual(parseOdontogram("no es json"), emptyOdontogram());
  const parsed = parseOdontogram(JSON.stringify({ den: "mixta", t: { 16: { s: "x", f: { o: "caries", z: "caries", m: "otra" }, n: "  " }, 99: { s: "ausente" }, 36: { s: "ausente", f: { o: "caries" } } } }));
  assert.equal(parsed.den, "mixta");
  assert.deepEqual(parsed.t, { 16: { f: { o: "caries" } }, 36: { s: "ausente" } });
  assert.equal(serializeOdontogram(emptyOdontogram()), "");
  // Peor caso realista: todas las piezas con estado, cinco caras y nota larga.
  let o = emptyOdontogram("mixta");
  for (const row of rowsFor("mixta")) for (const n of row) {
    o = toggleStatus(o, n, "extraer");
    for (const s of ["o", "m", "d", "v", "l"] as const) o = toggleSurface(o, n, s, "caries");
    o = setToothNote(o, n, "x".repeat(80));
  }
  assert.ok(serializeOdontogram(o).length > ODONTOGRAM_MAX_CHARS, "el editor debe frenar este caso");
});

// 4.1 · Registro sanitario del ISP (complementa el vademécum base de F-006): lectura del archivo, importación
// repetible, búsqueda, la tabla {{consulta.receta}} en la plantilla de receta y el plan que trae vademécum.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { readStatementFile } from "../src/lib/reconciliation/statement";
import {
  classifySaleCondition,
  extractStrength,
  findCatalogHeader,
  needsOfficialForm,
  planCatalogImport,
  queryTerms,
  rankMedications,
  searchTextOf,
  toMedicationRows,
} from "../src/lib/prescriptions/ispCatalog";
import { planHasVademecum, splitAtVariable } from "../src/lib/prescriptions/prescriptions";
import { fillBlocks, parseTemplateHtml, unknownVariables } from "../src/lib/documents/documentTemplate";
import { onlinePaymentBreakdown } from "../src/lib/dashboard/moduleMetrics";

const sample = () => {
  const table = readStatementFile(new Uint8Array(readFileSync("tests/fixtures/vademecum/isp-muestra.csv")));
  const h = findCatalogHeader(table);
  return toMedicationRows(table[h], table.slice(h + 1));
};

test("4.1 · lee el archivo del ISP: columnas por alias, condición de venta, concentración y vigencia", () => {
  const { rows, skipped, missing } = sample();
  assert.deepEqual(missing, []);
  assert.equal(rows.length, 6);
  assert.equal(skipped, 1, "la fila sin registro no entra");
  const para = rows.find((r) => r.ispRegistry === "F-1234/18")!;
  assert.equal(para.activeIngredient, "Paracetamol");
  assert.equal(para.strength, "500 mg");
  assert.equal(para.saleCondition, "DIRECTA");
  assert.equal(rows.find((r) => r.ispRegistry === "F-4410/19")!.saleCondition, "RETENIDA");
  assert.equal(rows.find((r) => r.ispRegistry === "F-5510/16")!.saleCondition, "CHEQUE");
  assert.equal(rows.find((r) => r.ispRegistry === "F-3310/17")!.strength, "250 mg/5 mL");
  assert.equal(rows.find((r) => r.ispRegistry === "F-6610/12")!.active, false, "registro cancelado queda no vigente");
  assert.equal(classifySaleCondition("R"), "RECETA");
  assert.equal(classifySaleCondition(""), "DESCONOCIDA");
  assert.equal(extractStrength("Losartán potásico 50 MG"), "50 MG");
});

test("4.1 · importación repetible: la segunda pasada no cambia nada; lo que ya no viene queda no vigente", () => {
  const { rows } = sample();
  const first = planCatalogImport([], rows);
  assert.equal(first.create.length, 6);
  const again = planCatalogImport(rows, rows);
  assert.deepEqual([again.create.length, again.update.length, again.deactivate.length, again.unchanged], [0, 0, 0, 6]);
  const changed = rows.map((r) => (r.ispRegistry === "F-2201/20" ? { ...r, saleCondition: "RETENIDA" as const } : r));
  assert.deepEqual(planCatalogImport(rows, changed).update.map((r) => r.ispRegistry), ["F-2201/20"]);
  const shorter = rows.filter((r) => r.ispRegistry !== "F-1234/18");
  assert.deepEqual(planCatalogImport(rows, shorter).deactivate, ["F-1234/18"]);
  assert.deepEqual(planCatalogImport(rows, shorter, { fullFile: false }).deactivate, [], "archivo parcial no desactiva");
});

test("4.1 · búsqueda por nombre o principio activo, sin tildes y en cualquier orden", () => {
  const { rows } = sample();
  const indexed = rows.map((r) => ({ ...r, searchText: searchTextOf(r) }));
  const find = (q: string) => rankMedications(indexed.filter((m) => queryTerms(q).every((t) => m.searchText.includes(t))), q).map((m) => m.ispRegistry);
  assert.deepEqual(find("amoxi"), ["F-3310/17"]);
  assert.deepEqual(find("SUSPENSION amoxicilina"), ["F-3310/17"], "sin tilde y en otro orden");
  assert.deepEqual(find("metamizol"), ["F-6610/12"], "por principio activo");
  assert.deepEqual(queryTerms("a"), [], "una letra no busca");
});

test("4.1 · {{consulta.receta}}: la tabla va donde está el dato; sin el dato, al final", () => {
  const html = "<p>Paciente: {{paciente.nombre}}</p><h3>Medicamentos</h3><p>{{consulta.receta}}</p><p>Indicaciones: {{consulta.indicaciones}}</p>";
  assert.deepEqual(unknownVariables(html), [], "las variables nuevas están en el catálogo");
  const split = splitAtVariable(parseTemplateHtml(html), "consulta.receta");
  assert.equal(split.found, true);
  assert.equal(split.before.length, 2, "paciente y título arriba");
  assert.equal(split.after.length, 1, "indicaciones abajo");
  const bottom = fillBlocks(split.after, { "consulta.indicaciones": "Reposo 48 horas" });
  assert.equal(bottom.blocks[0].kind !== "pagebreak" && bottom.blocks[0].runs.map((r) => r.text).join(""), "Indicaciones: Reposo 48 horas");
  const none = splitAtVariable(parseTemplateHtml("<p>Paciente: {{paciente.nombre}}</p>"), "consulta.receta");
  assert.deepEqual([none.found, none.before.length, none.after.length], [false, 1, 0]);
  const inline = splitAtVariable(parseTemplateHtml("<p>Receta: {{consulta.receta}}</p>"), "consulta.receta");
  assert.equal(inline.before.length, 1, "el texto que acompaña al dato se conserva");
});

test("4.1 · vademécum con buscador solo en Plus y Total", () => {
  assert.deepEqual(["esencial", "consulta", "plus", "total"].map(planHasVademecum), [false, false, true, true]);
  assert.equal(needsOfficialForm("CHEQUE"), true);
  assert.equal(needsOfficialForm("RECETA"), false);
});

test("Inicio · pagos en línea del periodo por resultado", () => {
  assert.deepEqual(
    onlinePaymentBreakdown(["APPROVED", "APPROVED", "REFUNDED", "PARTIALLY_REFUNDED", "PENDING", "EXPIRED", "REJECTED"]).map((b) => b.value),
    [2, 2, 1, 2],
  );
});

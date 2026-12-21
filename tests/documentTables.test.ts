// F-007 · Tablas en las plantillas de documentos y caracteres fuera de Latin-1 en el PDF (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { blockRuns, fillBlocks, parseTemplateHtml, pdfSafe } from "../src/lib/documents/documentTemplate";
import { blocksToText } from "../src/lib/consents/consentSigning";
import { renderDocumentPdf } from "../src/server/documents/documentPdf";

// Lo que guarda el editor (TipTap) al insertar una tabla con fila de títulos.
const HTML =
  '<p>Paciente: <span data-variable="paciente.nombre">{{paciente.nombre}}</span></p>' +
  "<table><tbody>" +
  "<tr><th><p>Examen</p></th><th><p>Resultado</p></th></tr>" +
  '<tr><td><p><strong>Glicemia</strong></p></td><td><p>98 mg/dl</p><p>en ayunas</p></td></tr>' +
  '<tr><td><p>Médico</p></td><td><p><span data-variable="profesional.nombre">{{profesional.nombre}}</span></p></td></tr>' +
  "</tbody></table><p>Fin</p>";

test("la tabla se lee con su fila de títulos, celdas con varios párrafos y datos", () => {
  const blocks = parseTemplateHtml(HTML);
  assert.deepEqual(blocks.map((b) => b.kind), ["p", "table", "p"]);
  const t = blocks[1];
  assert.ok(t.kind === "table");
  assert.equal(t.rows.length, 3);
  assert.equal(t.rows[0].header, true);
  assert.equal(t.rows[1].header, false);
  assert.equal(t.rows[1].cells[0][0].bold, true);
  assert.equal(t.rows[1].cells[1].map((r) => r.text).join(""), "98 mg/dl\nen ayunas");
  assert.ok(blockRuns(t).some((r) => r.variable === "profesional.nombre"));

  const { blocks: filled, missing } = fillBlocks(blocks, { "paciente.nombre": "Ana Pérez" });
  assert.deepEqual(missing, ["profesional.nombre"]);
  const ft = filled[1];
  assert.ok(ft.kind === "table");
  assert.match(ft.rows[2].cells[1].map((r) => r.text).join(""), /^\[falta: /);
  assert.match(blocksToText("Informe", filled), /Glicemia \| 98 mg\/dl en ayunas/);
});

test("el PDF se arma con la tabla, también si pasa de una página", () => {
  const rows = Array.from({ length: 60 }, (_, i) => `<tr><td><p>Fila ${i + 1}</p></td><td><p>Dosis ≥ ${i} μg</p></td></tr>`).join("");
  const blocks = parseTemplateHtml(`<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr>${rows}</tbody></table>`);
  const pdf = renderDocumentPdf({ letterhead: { name: "Sede prueba" }, title: "Tabla larga", blocks });
  assert.ok(pdf.length > 1000);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  const pages = (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  assert.ok(pages >= 2, `esperaba 2 o más páginas, hubo ${pages}`);
});

test("fuera de Latin-1: equivalentes legibles en vez de borrar", () => {
  assert.equal(pdfSafe("“Hola” — ñandú… €5 😀"), '"Hola" - ñandú... EUR5 ');
  assert.equal(pdfSafe("Dosis ≥ 5 mg, ≤ 10 μg/kg → control"), "Dosis >= 5 mg, <= 10 µg/kg -> control");
  assert.equal(pdfSafe("Čapek, Łukasz, Őzil, Ștefan"), "Capek, Lukasz, Ozil, Stefan");
  assert.equal(pdfSafe("β-bloqueador y Δ peso"), "beta-bloqueador y delta peso");
  // Dentro de una palabra en griego no se traduce letra por letra: se omite.
  assert.equal(pdfSafe("Ελληνικά fin"), " fin");
  assert.equal(pdfSafe("37,5 °C ± 0,5 ½ comprimido, ñ y ü"), "37,5 °C ± 0,5 ½ comprimido, ñ y ü");
});

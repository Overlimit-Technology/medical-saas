// F-007: los documentos muestran símbolos clínicos y nombres de otros idiomas tal como se escribieron.
import assert from "node:assert/strict";
import { test } from "node:test";
import { jsPDF } from "jspdf";
import { parseTemplateHtml } from "../src/lib/documents/documentTemplate";
import { needsPdfFont, setupPdfFont } from "../src/lib/documents/pdfFont";
import { renderDocumentPdf } from "../src/server/documents/documentPdf";
import { pdfFontData } from "../src/server/documents/pdfFontFiles";

const render = (html: string) => renderDocumentPdf({ letterhead: { name: "Clínica Ñuñoa" }, title: "Indicaciones", blocks: parseTemplateHtml(html) }).toString("latin1");

test("solo se incrusta la letra cuando el texto la necesita", () => {
  assert.equal(needsPdfFont("Dolor: ñandú, 37,5 °C ± 0,5 ½"), false);
  assert.equal(needsPdfFont("Presión ≥ 140"), true);
  assert.ok(!render("<p>Reposo por 3 días, 37,5 °C</p>").includes("FontFile2"));
  const pdf = render("<p>Presión ≥ 140 → control</p>");
  assert.ok(pdf.includes("FontFile2") && pdf.includes("LiberationSans"));
});

test("símbolos, griego, cirílico y acentos quedan intactos; un emoji no rompe nada", () => {
  const data = pdfFontData();
  assert.ok(data);
  const { font, safe } = setupPdfFont(new jsPDF(), data);
  assert.equal(font, "LiberationSans");
  for (const text of ["Dosis ≥ 5 mg y ≤ 10 μg", "β-bloqueador, Δ peso → control", "Łukasz Čapek, Ștefan Őzil", "Ελληνικά", "Иван Петров", "€ 5 — «ok» “sí” …", "línea\notra"]) assert.equal(safe(text), text);
  assert.equal(safe("bien 😀"), "bien ");
  assert.equal(safe("a\u00a0b\u200bc"), "a bc");
  assert.equal(safe("✓ listo"), "(sí) listo");
});

test("mide igual que la letra de siempre: el diseño no se mueve", () => {
  const doc = new jsPDF();
  const { font } = setupPdfFont(doc, pdfFontData());
  const text = "Paciente con dolor lumbar de tres semanas, 60 mg cada 8 horas";
  for (const style of ["normal", "bold"]) {
    const [a, b] = ["helvetica", font].map((f) => doc.setFont(f, style).getTextWidth(text));
    assert.ok(Math.abs(a - b) / a < 0.02, `${style}: ${a} y ${b}`);
  }
});

test("sin los archivos de la letra el documento sale con equivalentes", () => {
  const { font, safe } = setupPdfFont(new jsPDF(), null);
  assert.equal(font, "helvetica");
  assert.equal(safe("≥ 5"), ">= 5");
});

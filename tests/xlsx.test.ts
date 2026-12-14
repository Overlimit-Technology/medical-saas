// F-031 · Excel mínimo y libro de Reportes (sin base).
// Ejecutar: npm run test:xlsx
import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { buildXlsx, columnLetter, sheetName } from "../src/lib/export/xlsx";
import { reportesWorkbook } from "../src/server/reportes/reportesExcel";
import type { ReportesData } from "../src/server/reportes/ReportesService";

const files = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));

test("arma un .xlsx con sus partes y una hoja por pestaña", () => {
  const f = files(buildXlsx([{ name: "A", rows: [["x"]] }, { name: "B", rows: [] }]));
  for (const p of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
    assert.ok(f[p], `falta ${p}`);
  }
  assert.match(f["xl/workbook.xml"], /<sheet name="A" sheetId="1"/);
});

test("el texto se escapa y nunca se guarda como fórmula", () => {
  const sheet = files(buildXlsx([{ name: "S", rows: [["<b>&\"", "=HYPERLINK(\"http://x\")", 42, null]] }]))["xl/worksheets/sheet1.xml"];
  assert.ok(sheet.includes("&lt;b&gt;&amp;&quot;"));
  assert.ok(!sheet.includes("<f>"), "no debe haber fórmulas");
  assert.ok(sheet.includes('<c r="C1" s="1"><v>42</v></c>'), "los números van como número (y la primera fila en negrita)");
  assert.ok(!sheet.includes('r="D1"'), "las celdas vacías no se escriben");
});

test("nombres de hoja válidos y únicos; letras de columna", () => {
  const used = new Set<string>();
  assert.equal(sheetName("Por/recurso:[x]", used), "Por recurso  x");
  assert.equal(sheetName("Resumen", used), "Resumen");
  assert.equal(sheetName("resumen", used), "resumen 2");
  assert.equal(sheetName("x".repeat(40), used).length, 31);
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(columnLetter), ["A", "Z", "AA", "AB", "ZZ", "AAA"]);
});

test("el libro de Reportes trae resumen, profesionales y recursos con el cambio porcentual", () => {
  const kpis = { income: 200, expense: 50, net: 150, completed: 10, noShow: 2, cancelled: 1, noShowRate: 17, occupancy: 40, newPatients: 3 };
  const prev = { ...kpis, income: 100, completed: 0 };
  const data = {
    periodo: "mes",
    current: { from: "2026-11-15", to: "2026-12-14" },
    previous: { from: "2026-10-16", to: "2026-11-14" },
    kpis,
    prev,
    byDoctor: [{ doctorId: "d", name: "Ana Pérez", completed: 10, completedPrev: 0, noShow: 2, cancelled: 1 }],
    byResource: [{ id: "r", name: "Box 1", kind: "BOX", status: "ACTIVE", appointments: 4, bookedMinutes: 120, occupancy: 12 }],
    boxes: 1,
  } as unknown as ReportesData;
  const [resumen, doctores, recursos] = reportesWorkbook(data, "Sede Centro");
  assert.deepEqual(resumen.rows[1], ["Ingresos", 200, 100, 100, 100, "CLP"]);
  assert.equal(resumen.rows[4][4], null, "sin base anterior (0) no hay cambio porcentual");
  assert.deepEqual(doctores.rows[1], ["Ana Pérez", 10, 0, 2, 1]);
  assert.deepEqual(recursos.rows[1], ["Box 1", "Box", 4, 120, 12]);
});

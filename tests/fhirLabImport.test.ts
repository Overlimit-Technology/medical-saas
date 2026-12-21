// F-023: leer resultados de laboratorio en FHIR R4. Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { FhirImportError, formatRun, normalizeRun, parseFhirLab } from "../src/lib/exams/fhirLabImport";

const bundle = {
  resourceType: "Bundle",
  type: "collection",
  entry: [
    { resource: { resourceType: "Patient", id: "p1", identifier: [{ system: "urn:oid:2.16.152", value: "12.345.678-5" }], name: [{ given: ["Ana"], family: "Pérez" }] } },
    {
      resource: {
        resourceType: "DiagnosticReport",
        id: "r1",
        status: "final",
        issued: "2026-12-20T10:00:00-03:00",
        conclusion: "Perfil lipídico con colesterol elevado.",
        result: [{ reference: "Observation/ldl" }, { reference: "Observation/glu" }],
      },
    },
    {
      resource: {
        resourceType: "Observation",
        id: "glu",
        code: { coding: [{ system: "http://loinc.org", code: "2345-7", display: "Glucosa" }] },
        valueQuantity: { value: 92, unit: "mg/dL" },
        referenceRange: [{ low: { value: 70 }, high: { value: 100 } }],
      },
    },
    {
      resource: {
        resourceType: "Observation",
        id: "ldl",
        code: { text: "Colesterol LDL" },
        valueQuantity: { value: 162.5, unit: "mg/dL" },
        referenceRange: [{ text: "< 130" }],
        interpretation: [{ coding: [{ code: "H" }] }],
      },
    },
    { resource: { resourceType: "Observation", id: "panel", code: { text: "Perfil" }, hasMember: [{ reference: "Observation/ldl" }] } },
    {
      resource: {
        resourceType: "Observation",
        id: "bp",
        code: { text: "Presión arterial" },
        component: [
          { code: { text: "Sistólica" }, valueQuantity: { value: 150, unit: "mmHg" }, referenceRange: [{ high: { value: 139 } }] },
          { code: { text: "Diastólica" }, valueQuantity: { value: 80, unit: "mmHg" } },
        ],
      },
    },
  ],
};

test("bundle: respeta el orden del informe, marca alto por interpretación y por rango, y trae al paciente", () => {
  const r = parseFhirLab(bundle);
  assert.deepEqual(r.values.map((v) => v.name), ["Colesterol LDL", "Glucosa", "Presión arterial · Sistólica", "Presión arterial · Diastólica"]);
  assert.deepEqual(r.values[0], { name: "Colesterol LDL", value: "162,5", unit: "mg/dL", range: "< 130", flag: "HIGH" });
  assert.deepEqual(r.values[1], { name: "Glucosa", value: "92", unit: "mg/dL", range: "70–100", flag: null });
  assert.equal(r.values[2].flag, "HIGH");
  assert.equal(r.outOfRange, true);
  assert.deepEqual(r.patient, { run: "12345678-5", name: "Ana Pérez" });
  assert.equal(r.notes, "Perfil lipídico con colesterol elevado.");
  assert.equal(r.issued, "2026-12-20T10:00:00-03:00");
});

test("DiagnosticReport con contained, texto, booleano y dato ausente", () => {
  const r = parseFhirLab({
    resourceType: "DiagnosticReport",
    subject: { display: "Juan Soto", identifier: { value: "9.876.543-k" } },
    result: [{ reference: "#a" }],
    contained: [
      { resourceType: "Observation", id: "a", code: { text: "Hemoglobina" }, valueQuantity: { value: 10.1, unit: "g/dL" }, interpretation: [{ coding: [{ code: "L" }] }] },
      { resourceType: "Observation", id: "b", code: { text: "VIH" }, valueCodeableConcept: { text: "No reactivo" } },
      { resourceType: "Observation", id: "c", code: { text: "Embarazo" }, valueBoolean: false },
      { resourceType: "Observation", id: "d", code: { text: "Ferritina" }, dataAbsentReason: { text: "muestra hemolizada" } },
    ],
  });
  assert.deepEqual(r.values.map((v) => `${v.name}=${v.value}${v.flag ? `(${v.flag})` : ""}`), ["Hemoglobina=10,1(LOW)", "VIH=No reactivo", "Embarazo=No", "Ferritina=Sin dato (muestra hemolizada)"]);
  assert.deepEqual(r.patient, { run: "9876543-K", name: "Juan Soto" });
});

test("errores claros: no es FHIR, sin resultados; y el RUN se normaliza", () => {
  assert.throws(() => parseFhirLab({ hola: 1 }), FhirImportError);
  assert.throws(() => parseFhirLab({ resourceType: "Bundle", entry: [] }), /no trae resultados/);
  assert.equal(normalizeRun("12.345.678-5"), "12345678-5");
  assert.equal(normalizeRun("1-9"), null);
  assert.equal(formatRun("12345678-5"), "12.345.678-5");
  assert.equal(formatRun("9876543-K"), "9.876.543-K");
});

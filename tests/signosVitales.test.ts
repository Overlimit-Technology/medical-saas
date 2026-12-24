// Fase A médica · Signos vitales y mediciones: lo imposible se detecta y, si se adivina la coma que faltó, se ofrece.
import assert from "node:assert/strict";
import { test } from "node:test";
import { measureProblems, readVital, vitalNumber, vitalProblems } from "../src/lib/clinical/vitals";

test("se lee como se escribe: con coma, con punto o con la unidad al lado", () => {
  assert.equal(vitalNumber("38,7"), 38.7);
  assert.equal(vitalNumber("38.7 °C"), 38.7);
  assert.equal(vitalNumber("72 kg"), 72);
  assert.equal(vitalNumber("treinta"), null);
  assert.deepEqual(readVital("temperature", ""), { value: null, problem: null, fix: null }, "vacío no es un error");
  assert.equal(readVital("temperature", "36,5").value, 36.5);
});

test("un valor imposible se explica y se ofrece el que se quiso escribir", () => {
  const fever = readVital("temperature", "387");
  assert.equal(fever.value, null);
  assert.match(fever.problem ?? "", /387 no es posible: va entre/);
  assert.equal(fever.fix, "38,7");
  assert.equal(readVital("height", "1,72").fix, "172", "talla en metros");
  assert.match(readVital("heartRate", "ochenta").problem ?? "", /no es un número/);
  assert.equal(readVital("heartRate", "9999").fix, null, "si no se puede adivinar, no se inventa");
});

test("la presión al revés se detecta y se da vuelta con un toque", () => {
  const [p] = vitalProblems({ systolicBp: "80", diastolicBp: "120" });
  assert.match(p.problem, /80\/120 está al revés/);
  assert.deepEqual(p.fix, { systolicBp: "120", diastolicBp: "80" });
  assert.deepEqual(vitalProblems({ systolicBp: "120", diastolicBp: "80", temperature: "36,5" }), []);
  assert.deepEqual(vitalProblems(undefined), []);
});

test("en las fichas de especialidad solo las medidas del cuerpo impiden firmar", () => {
  const type = { blocks: [{ id: "b", title: "B", fields: [
    { id: "body.weight", label: "Peso", kind: "number" },
    { id: "body.waist", label: "Cintura", kind: "number", min: 30, max: 250 },
    { id: "nutri.kcal", label: "Calorías", kind: "number", min: 800, max: 4000 },
  ] }] } as never;
  const found = measureProblems(type, { "body.weight": "7200", "body.waist": "900", "nutri.kcal": "9000" });
  assert.deepEqual(found.map((f) => f.id), ["body.weight", "body.waist"], "las calorías son criterio del profesional");
  assert.equal(found[0].fix, "72");
  assert.equal(found[1].fix, "90");
  assert.deepEqual(measureProblems(type, { "body.weight": "72,5" }), []);
  assert.deepEqual(measureProblems(null, { "body.weight": "7200" }), []);
});

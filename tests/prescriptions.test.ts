// F-006 · Reglas de las recetas y vademécum (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { PrescriptionError, allergyWarnings, cleanItems, cleanNotes, itemLine, prescriptionControl, prescriptionText, searchVademecum } from "../src/lib/prescriptions/prescriptions";
import { VADEMECUM } from "../src/lib/prescriptions/vademecum";

const item = (o: Record<string, unknown>) => ({ name: "Paracetamol", presentation: "comprimido 500 mg", dose: "1 comprimido", route: "Oral", frequency: "Cada 8 horas", duration: "Por 5 días", quantity: "15 comprimidos", instructions: "", ...o });

test("F-006: el vademécum no repite nombres y todo tiene presentación y grupo", () => {
  const names = VADEMECUM.map((e) => e.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  for (const e of VADEMECUM) {
    assert.ok(e.group && e.forms.length, e.name);
  }
  assert.ok(VADEMECUM.length >= 150);
});

test("F-006: buscador sin tildes, primero lo que empieza igual y también por grupo", () => {
  assert.deepEqual(searchVademecum("a"), [], "con menos de 2 letras no busca");
  assert.equal(searchVademecum("amoxi")[0].name, "Amoxicilina");
  assert.ok(searchVademecum("acido ac").some((e) => e.name === "Ácido acetilsalicílico"));
  assert.ok(searchVademecum("clavul").some((e) => e.name === "Amoxicilina con ácido clavulánico"), "busca palabras del medio");
  const aine = searchVademecum("aine", 20);
  assert.ok(aine.length > 5 && aine.every((e) => e.group === "AINE"));
});

test("F-006: cada medicamento necesita nombre e indicación, sin repetidos", () => {
  assert.throws(() => cleanItems([]), /al menos un medicamento/);
  assert.throws(() => cleanItems([item({ name: "  " })]), /nombre del medicamento 1/);
  assert.throws(() => cleanItems([item({ dose: "", frequency: "", instructions: "" })]), /Indica cómo usar Paracetamol/);
  assert.throws(() => cleanItems([item({}), item({ name: "paracetamol" })]), /repetido/);
  assert.throws(() => cleanItems(Array.from({ length: 21 }, (_, i) => item({ name: `M${i}` }))), /hasta 20/);
  const [clean] = cleanItems([item({ name: "  Ibuprofeno   400 ", extra: "x", dose: 5 })]);
  assert.equal(clean.name, "Ibuprofeno 400");
  assert.equal(clean.dose, "", "lo que no es texto se descarta");
  assert.ok(!("extra" in clean));
  assert.equal(cleanNotes("  "), null);
  assert.throws(() => cleanNotes("x".repeat(1001)), PrescriptionError);
});

test("F-006: texto de la receta para la ficha", () => {
  const [a] = cleanItems([item({ instructions: "Con comida" })]);
  assert.equal(itemLine(a), "Paracetamol comprimido 500 mg: 1 comprimido, oral, cada 8 horas, por 5 días. Cantidad: 15 comprimidos. Con comida");
  assert.equal(prescriptionText([a], "Control en 7 días", 12).split("\n")[0], "Receta N.º 12");
  assert.match(prescriptionText([a], "Control en 7 días"), /Indicaciones: Control en 7 días$/);
});

test("F-006: receta retenida o cheque según el medicamento más exigente", () => {
  assert.equal(prescriptionControl([{ name: "Paracetamol" }]), null);
  assert.equal(prescriptionControl([{ name: "Paracetamol" }, { name: "amoxicilina" }]), "retenida");
  assert.equal(prescriptionControl([{ name: "Clonazepam" }, { name: "Morfina" }]), "cheque");
  assert.equal(prescriptionControl([{ name: "Medicamento inventado" }]), null);
});

test("F-006: avisos de alergia por nombre y por grupo, sin falsos positivos comunes", () => {
  assert.deepEqual(allergyWarnings([{ name: "Amoxicilina" }], ""), []);
  assert.deepEqual(allergyWarnings([{ name: "Amoxicilina" }], "No refiere alergias"), []);
  assert.deepEqual(allergyWarnings([{ name: "Amoxicilina" }], "Niega"), []);
  const byGroup = allergyWarnings([{ name: "Amoxicilina con ácido clavulánico" }, { name: "Paracetamol" }], "Alérgica a la penicilina (urticaria)");
  assert.equal(byGroup.length, 1);
  assert.match(byGroup[0].reason, /Penicilinas/);
  assert.equal(allergyWarnings([{ name: "Ibuprofeno" }], "ibuprofeno, mariscos").length, 1);
  assert.equal(allergyWarnings([{ name: "Naproxeno" }], "AINES").length, 1);
  assert.equal(allergyWarnings([{ name: "Cotrimoxazol (sulfametoxazol con trimetoprima)" }], "sulfas").length, 1);
  assert.deepEqual(allergyWarnings([{ name: "Ácido fólico" }], "ácido valproico"), [], "«ácido» solo no basta");
  assert.deepEqual(allergyWarnings([{ name: "Vitamina D3 (colecalciferol)" }], "vitamina C"), []);
});

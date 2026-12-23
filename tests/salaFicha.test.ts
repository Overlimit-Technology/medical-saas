// Rediseño fase 4 · Ficha corta de la sala: qué es obligatorio, qué se copia y cómo se guardan los ejercicios. Sin base.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findDefaultType, fieldIdsOf } from "../src/lib/clinical/attentionTypes";
import { F, SESSION_KEY, copyPrevious, missingToClose, noteRequired, readExercises, shortSession, writeExercises } from "../src/lib/sala-kine/ficha";

const full = { [F.painStart]: "6", [F.techniques]: '["Gimnasio"]', [F.exercises]: "Sentadilla · 3x12 · 10 kg", [F.tolerance]: "Buena", [F.painEnd]: "4", [F.next]: "Mantener" };

test("sala: una sesión completa se cierra; lo que falta se nombra", () => {
  assert.deepEqual(missingToClose(full), []);
  assert.equal(missingToClose({}).length, 5);
  assert.deepEqual(missingToClose({ ...full, [F.painEnd]: "11" }), ["dolor al terminar"]);
  assert.deepEqual(missingToClose({ ...full, [F.painStart]: "0", [F.painEnd]: "0" }), []);
});

test("sala: la nota es obligatoria con mala tolerancia o si subió el dolor", () => {
  assert.equal(noteRequired(full), false);
  assert.equal(noteRequired({ ...full, [F.tolerance]: "Mala" }), true);
  assert.equal(noteRequired({ ...full, [F.painEnd]: "7" }), true);
  assert.equal(missingToClose({ ...full, [F.painEnd]: "7", [F.note]: "Molestia al subir escalas" }).length, 0);
});

test("sala: copiar la sesión anterior nunca trae dolor, tolerancia ni nota", () => {
  assert.deepEqual(Object.keys(copyPrevious({ ...full, [F.note]: "algo" })).sort(), [F.exercises, F.techniques].sort());
});

test("sala: los ejercicios se guardan legibles y se vuelven a leer igual", () => {
  const rows = [
    { name: "Sentadilla", sets: "3", reps: "12", load: "10" },
    { name: "Bicicleta 10 min", sets: "", reps: "", load: "" },
    { name: "Puente", sets: "2", reps: "", load: "" },
  ];
  assert.equal(writeExercises(rows), "Sentadilla · 3x12 · 10 kg\nBicicleta 10 min\nPuente · 2 series");
  assert.deepEqual(readExercises(writeExercises(rows)), rows);
  assert.equal(readExercises("Sentadilla 3x12, puente")[0].name, "Sentadilla 3x12, puente");
});

test("sala: la estructura corta acepta todos los campos que usa la pantalla", () => {
  const ids = fieldIdsOf(shortSession(findDefaultType(SESSION_KEY)!));
  for (const id of Object.values(F)) assert.ok(ids.has(id), id);
});

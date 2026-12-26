import assert from "node:assert/strict";
import { test } from "node:test";
import { VISIT_LABEL, VISIT_TONE, statusLabel, visitStage } from "../src/lib/agenda/visitState";

test("cada etapa de la visita tiene un solo nombre y un color", () => {
  const labels = Object.values(VISIT_LABEL);
  assert.equal(new Set(labels).size, labels.length, "no hay dos etapas con el mismo nombre");
  for (const stage of Object.keys(VISIT_LABEL)) assert.ok(VISIT_TONE[stage as keyof typeof VISIT_TONE], `falta el color de ${stage}`);
});

test("el estado guardado se muestra con palabras simples y ninguno queda en inglés", () => {
  for (const status of ["SCHEDULED", "CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"]) {
    assert.ok(statusLabel(status), `falta el nombre de ${status}`);
    assert.doesNotMatch(statusLabel(status), /[A-Z]{3,}|_/);
  }
  assert.equal(statusLabel("NO_SHOW"), "No vino");
  assert.equal(statusLabel("COMPLETED"), "Atendida");
});

test("la etapa sigue el recorrido de la persona por la clínica", () => {
  const base = { status: "CONFIRMED" } as Parameters<typeof visitStage>[0];
  assert.equal(VISIT_LABEL[visitStage(base)], "Confirmada");
  assert.equal(VISIT_LABEL[visitStage({ ...base, status: "SCHEDULED" } as typeof base)], "Por confirmar");
  assert.equal(VISIT_LABEL[visitStage({ ...base, status: "CANCELLED" } as typeof base)], "Cancelada");
  const at = "2026-12-26T12:00:00Z";
  assert.equal(VISIT_LABEL[visitStage({ ...base, arrivedAt: at })], "En sala de espera");
  assert.equal(VISIT_LABEL[visitStage({ ...base, arrivedAt: at, calledAt: at })], "Le toca pasar");
  assert.equal(VISIT_LABEL[visitStage({ ...base, arrivedAt: at, calledAt: at, inAttentionAt: at })], "En atención");
  // Si ya terminó, manda cómo terminó aunque hayan quedado marcadas las horas.
  assert.equal(VISIT_LABEL[visitStage({ status: "COMPLETED", arrivedAt: at, inAttentionAt: at })], "Atendida");
});

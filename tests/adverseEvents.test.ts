// GC06 · Eventos adversos: reglas puras (sin base).
// Ejecutar: npm run test:eventos-adversos
import assert from "node:assert/strict";
import { test } from "node:test";
import { AE_CATEGORIES, AE_SEVERITIES, canMove, closeProblem, isUrgentSeverity, summarizeEvents } from "../src/lib/quality/adverseEvents";

test("graves y centinela avisan de inmediato; el resto no", () => {
  assert.deepEqual(AE_SEVERITIES.filter((s) => isUrgentSeverity(s.key)).map((s) => s.key), ["GRAVE", "CENTINELA"]);
});

test("un grave o centinela no se cierra sin análisis y medidas", () => {
  assert.match(closeProblem({ severity: "CENTINELA", analysis: "", correctiveActions: "x" }) ?? "", /análisis/);
  assert.match(closeProblem({ severity: "GRAVE", analysis: "causa", correctiveActions: "  " }) ?? "", /medidas/);
  assert.equal(closeProblem({ severity: "GRAVE", analysis: "causa", correctiveActions: "medida" }), null);
  assert.equal(closeProblem({ severity: "LEVE" }), null, "un leve se puede cerrar sin análisis");
});

test("estados: se analiza, se cierra y se reabre; nunca vuelve a «Notificado»", () => {
  assert.equal(canMove("REPORTADO", "EN_ANALISIS"), true);
  assert.equal(canMove("REPORTADO", "CERRADO"), true);
  assert.equal(canMove("CERRADO", "EN_ANALISIS"), true);
  assert.equal(canMove("EN_ANALISIS", "REPORTADO"), false);
  assert.equal(canMove("CERRADO", "CERRADO"), false);
});

test("el resumen cuenta por gravedad, por tipo y los abiertos", () => {
  const at = new Date();
  const s = summarizeEvents([
    { severity: "LEVE", category: "CAIDA", status: "CERRADO", occurredAt: at },
    { severity: "CENTINELA", category: "MEDICACION", status: "EN_ANALISIS", occurredAt: at },
    { severity: "LEVE", category: "CAIDA", status: "REPORTADO", occurredAt: at },
  ]);
  assert.equal(s.total, 3);
  assert.equal(s.open, 2);
  assert.equal(s.bySeverity.LEVE, 2);
  assert.equal(s.bySeverity.CENTINELA, 1);
  assert.equal(s.bySeverity.SIN_DANO, 0);
  assert.equal(s.byCategory.CAIDA, 2);
});

test("los tipos y gravedades tienen claves únicas", () => {
  assert.equal(new Set(AE_CATEGORIES.map((c) => c.key)).size, AE_CATEGORIES.length);
  assert.equal(new Set(AE_SEVERITIES.map((c) => c.key)).size, AE_SEVERITIES.length);
});

// F-044 · Ticket promedio, recurrencia y retención (sin base).
// Ejecutar: npm run test:fidelizacion
import assert from "node:assert/strict";
import { test } from "node:test";
import { avgTicket, recurrenceRate, retentionRate } from "../src/lib/reportes/loyalty";

test("ticket promedio: cobrado / atenciones, sin atenciones no hay dato", () => {
  assert.equal(avgTicket(100000, 3), 33333);
  assert.equal(avgTicket(50000, 0), null);
});

test("recurrencia: % de atendidos que ya venían de antes", () => {
  assert.equal(recurrenceRate(4, 1), 25);
  assert.equal(recurrenceRate(0, 0), null);
  assert.equal(recurrenceRate(2, 5), 100, "nunca pasa de 100");
});

test("retención: % de los del período anterior que volvieron", () => {
  assert.equal(retentionRate(["a", "b", "c", "d"], ["b", "d", "x"]), 50);
  assert.equal(retentionRate([], ["a"]), null);
  assert.equal(retentionRate(["a", "a"], ["a"]), 100, "un paciente cuenta una vez");
});

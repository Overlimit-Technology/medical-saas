// F-011 · Recursos con varias unidades iguales (reglas puras, sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasFreeUnit, peakUsage } from "../src/server/resources/ResourceService";
const at = (hhmm: string) => new Date(`2026-12-15T${hhmm}:00.000Z`);
const use = (a: string, b: string) => ({ startAt: at(a), endAt: at(b) });

test("F-011: el uso máximo cuenta solo las citas que se cruzan entre sí", () => {
  // 9-10 y 10-11 nunca coinciden: entre 9:30 y 10:30 se usa una sola unidad.
  assert.equal(peakUsage([use("09:00", "10:00"), use("10:00", "11:00")], at("09:30"), at("10:30")), 1);
  assert.equal(peakUsage([use("09:00", "10:30"), use("10:00", "11:00")], at("09:30"), at("10:30")), 2);
  // Fuera del horario pedido no cuenta.
  assert.equal(peakUsage([use("07:00", "08:00")], at("09:00"), at("10:00")), 0);
});

test("F-011: con N unidades se puede reservar hasta que las N están tomadas", () => {
  const two = [use("09:00", "10:00"), use("09:30", "10:30")];
  assert.equal(hasFreeUnit(1, [use("09:00", "10:00")], at("09:30"), at("10:00")), false, "con 1 unidad, como antes");
  assert.equal(hasFreeUnit(2, [use("09:00", "10:00")], at("09:30"), at("10:00")), true);
  assert.equal(hasFreeUnit(2, two, at("09:45"), at("10:15")), false);
  assert.equal(hasFreeUnit(3, two, at("09:45"), at("10:15")), true);
  assert.equal(hasFreeUnit(0, [], at("09:00"), at("10:00")), true, "0 se trata como 1");
});

// F-017 · «Cualquier profesional» en la reserva online (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeAnySlots, pickProfessional } from "../src/lib/booking/anyProfessional";

const slot = (doctorId: string, time: string) => ({ doctorId, date: "2026-12-21", time, startAt: `2026-12-21T${time}:00.000Z`, endAt: `2026-12-21T${time}:30.000Z` });

test("F-017: cada hora se ofrece una vez, ordenada y con cuántos la tienen libre", () => {
  const merged = mergeAnySlots([slot("b", "10:00"), slot("a", "09:00"), slot("a", "10:00"), slot("c", "10:00")]);
  assert.deepEqual(merged.map((s) => [s.time, s.options, s.doctorId]), [["09:00", 1, "any"], ["10:00", 3, "any"]]);
  assert.equal(mergeAnySlots([slot("a", "09:00"), slot("a", "10:00")], 1).length, 1);
  assert.deepEqual(mergeAnySlots([]), []);
});

test("F-017: se asigna quien tenga menos citas ese día; a igualdad, por nombre", () => {
  const names = new Map([["a", "Zoila"], ["b", "Ana"], ["c", "Berta"]]);
  assert.equal(pickProfessional(["a", "b", "c"], new Map([["a", 1], ["b", 3], ["c", 2]]), names), "a");
  assert.equal(pickProfessional(["a", "b", "c"], new Map(), names), "b", "sin citas: Ana antes que Berta y Zoila");
  assert.equal(pickProfessional(["a", "c"], new Map([["a", 2], ["c", 2]]), names), "c");
  assert.equal(pickProfessional([], new Map(), names), null);
});

// CR04 · Controles vencidos: regla pura (sin base).
// Ejecutar: npm run test:controles
import assert from "node:assert/strict";
import { test } from "node:test";
import { overdueControls } from "../src/lib/treatments/controls";
import { RULES } from "../src/lib/tasks/catalog";

const botox = { id: "t1", name: "Toxina botulínica", controlEveryDays: 120 };
const kine = { id: "t2", name: "Kinesiología", controlEveryDays: 30 };
const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

test("vence N días después de la última vez y cuenta los días de atraso", () => {
  const rows = overdueControls({ treatments: [botox], done: [{ patientId: "p1", treatmentId: "t1", at: at("2026-08-01") }], bookedPatientIds: new Set(), today: "2026-12-14" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dueDate, "2026-11-29");
  assert.equal(rows[0].overdueDays, 15);
});

test("usa la última vez que se hizo, no la primera", () => {
  const rows = overdueControls({
    treatments: [botox],
    done: [
      { patientId: "p1", treatmentId: "t1", at: at("2026-04-01") },
      { patientId: "p1", treatmentId: "t1", at: at("2026-10-01") },
    ],
    bookedPatientIds: new Set(),
    today: "2026-12-14",
  });
  assert.equal(rows.length, 0, "el control de la sesión de octubre vence en enero");
});

test("no avisa si tiene hora futura, si aún no vence, si pasó el máximo o si el tratamiento no tiene control", () => {
  const done = [
    { patientId: "p1", treatmentId: "t2", at: at("2026-10-01") },
    { patientId: "p2", treatmentId: "t2", at: at("2026-12-01") },
    { patientId: "p3", treatmentId: "t2", at: at("2025-01-01") },
    { patientId: "p4", treatmentId: "sin-control", at: at("2026-01-01") },
    { patientId: "p5", treatmentId: "t2", at: at("2026-10-01") },
  ];
  const rows = overdueControls({ treatments: [kine], done, bookedPatientIds: new Set(["p1"]), today: "2026-12-14" });
  assert.deepEqual(rows.map((r) => r.patientId), ["p5"]);
});

test("ordena del más atrasado al menos atrasado", () => {
  const rows = overdueControls({
    treatments: [kine],
    done: [
      { patientId: "a", treatmentId: "t2", at: at("2026-11-01") },
      { patientId: "b", treatmentId: "t2", at: at("2026-09-01") },
    ],
    bookedPatientIds: new Set(),
    today: "2026-12-14",
  });
  assert.deepEqual(rows.map((r) => r.patientId), ["b", "a"]);
});

test("la regla «Control vencido» está en el catálogo de Tareas", () => {
  const rule = RULES.find((r) => r.key === "CONTROL_VENCIDO");
  assert.ok(rule);
  assert.equal(rule!.type, "CALL");
});

// F-029 · Mantención de equipos: reglas puras (sin base).
// Ejecutar: npm run test:mantenciones
import assert from "node:assert/strict";
import { test } from "node:test";
import { countsForSchedule, maintenanceState, nextMaintenanceDate } from "../src/lib/resources/maintenance";
import { RULES } from "../src/lib/tasks/catalog";

const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

test("la próxima mantención se cuenta desde la última preventiva, o desde que se registró el equipo", () => {
  assert.equal(nextMaintenanceDate({ everyDays: 30, lastScheduled: at("2026-11-01"), createdAt: at("2026-01-01") }), "2026-12-01");
  assert.equal(nextMaintenanceDate({ everyDays: 30, lastScheduled: null, createdAt: at("2026-11-10") }), "2026-12-10");
  assert.equal(nextMaintenanceDate({ everyDays: null, lastScheduled: at("2026-11-01"), createdAt: at("2026-01-01") }), null);
});

test("estado: vencida, por vencer (30 días) o al día", () => {
  assert.equal(maintenanceState("2026-12-13", "2026-12-14"), "overdue");
  assert.equal(maintenanceState("2026-12-14", "2026-12-14"), "soon");
  assert.equal(maintenanceState("2027-01-13", "2026-12-14"), "soon");
  assert.equal(maintenanceState("2027-01-14", "2026-12-14"), "ok");
  assert.equal(maintenanceState(null, "2026-12-14"), null);
});

test("una reparación no reinicia el plazo; preventiva y calibración sí", () => {
  assert.equal(countsForSchedule("CORRECTIVA"), false);
  assert.equal(countsForSchedule("PREVENTIVA"), true);
  assert.equal(countsForSchedule("CALIBRACION"), true);
});

test("la regla «Mantención de equipo» está en Tareas", () => {
  assert.ok(RULES.some((r) => r.key === "MANTENCION_EQUIPO"));
});

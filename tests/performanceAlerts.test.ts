// F-044 · Alertas de desempeño (sin base).
// Ejecutar: npm run test:alertas-desempeno
import assert from "node:assert/strict";
import { test } from "node:test";
import { performanceAlerts, type AlertKpis } from "../src/lib/reportes/alerts";
import { RULES } from "../src/lib/tasks/catalog";

const base: AlertKpis = { net: 1_000_000, completed: 40, noShowRate: 10, occupancy: 60, retention: 50, avgTicket: 25_000 };

test("sin cambios notables no hay alertas", () => {
  assert.deepEqual(performanceAlerts({ ...base, net: 900_000, completed: 35, noShowRate: 13, occupancy: 52 }, base), []);
});

test("alerta cada indicador que cae (o inasistencias que suben) sobre el umbral", () => {
  const keys = performanceAlerts({ net: 700_000, completed: 30, noShowRate: 16, occupancy: 45, retention: 35, avgTicket: 18_000 }, base).map((a) => a.key);
  assert.deepEqual(keys, ["INGRESOS", "ATENCIONES", "INASISTENCIA", "OCUPACION", "RETENCION", "TICKET"]);
});

test("con poca actividad en el período anterior no se alerta (sería ruido)", () => {
  assert.deepEqual(performanceAlerts({ ...base, completed: 1, net: 0 }, { ...base, completed: 9 }), []);
});

test("el título dice el valor actual y el anterior", () => {
  const [a] = performanceAlerts({ ...base, retention: 30 }, base);
  assert.equal(a.title, "Bajó la retención: 30 % contra 50 % los 30 días anteriores");
});

test("la regla está en Tareas", () => {
  assert.ok(RULES.some((r) => r.key === "DESEMPENO_BAJA"));
});

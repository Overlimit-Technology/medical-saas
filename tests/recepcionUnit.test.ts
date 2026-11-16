// Panel de recepción: registro de widgets, permisos y etapas de la sala de espera (sin servidor).
import assert from "node:assert/strict";
import { test } from "node:test";
import { FACTORY_LAYOUT, availableWidgets, normalizeWidget, optionsOf, readLayout } from "../src/lib/reception/widgets";
import { stageOf } from "../src/server/recepcion/RecepcionService";

const secretaria = { role: "SECRETARY", permissions: ["AGENDA", "PATIENTS", "CAJA", "TAREAS", "CHAT"] };
const contador = { role: "SECRETARY", permissions: ["CAJA", "REPORTES", "TAREAS"] };
const profesional = { role: "DOCTOR", permissions: ["CLINICAL_VISITS", "TAREAS"] };

test("cada cargo solo puede usar los widgets de sus permisos", () => {
  assert.deepEqual(availableWidgets(secretaria).map((w) => w.key), ["kpis", "agenda", "waiting", "tasks", "cash"]);
  assert.deepEqual(availableWidgets(contador).map((w) => w.key), ["tasks", "cash"]);
  assert.deepEqual(availableWidgets(profesional).map((w) => w.key), ["waiting", "tasks"]);
});

test("un layout guardado pierde los widgets sin permiso, los repetidos y los tamaños inválidos", () => {
  const raw = { version: 1, widgets: [...FACTORY_LAYOUT.widgets, { id: "x", key: "agenda", w: 2, h: 2, options: {} }, { id: "y", key: "tasks", w: 1, h: 1, options: { filter: "inventado" } }] };
  const forContador = readLayout(raw, contador)!;
  assert.deepEqual(forContador.widgets.map((w) => w.key), ["tasks", "cash"]);
  const forSec = readLayout(raw, secretaria)!;
  assert.equal(forSec.widgets.filter((w) => w.key === "agenda").length, 1, "un solo widget de agenda");
  assert.equal(readLayout({ version: 2, widgets: [] }, secretaria), null);
  assert.equal(readLayout("basura", secretaria), null);
});

test("opciones: valores por defecto y saneo de lo inválido", () => {
  assert.equal(optionsOf("waiting", {}).thresholdMinutes, 15);
  assert.equal(optionsOf("waiting", { thresholdMinutes: 9999 }).thresholdMinutes, 15);
  assert.equal(optionsOf("tasks", { filter: "overdue" }).filter, "overdue");
  const w = normalizeWidget({ id: "a", key: "agenda", w: 1, h: 9, options: { view: "tabs" } });
  assert.deepEqual([w.w, w.h, (w.options as { view: string }).view], [2, 4, "tabs"]);
});

test("etapa de la cita: agendada -> confirmada -> en sala -> llamado -> en atención -> atendida", () => {
  const t = new Date();
  const base = { arrivedAt: null, calledAt: null, inAttentionAt: null };
  assert.equal(stageOf({ status: "SCHEDULED", ...base }), "SCHEDULED");
  assert.equal(stageOf({ status: "CONFIRMED", ...base }), "CONFIRMED");
  assert.equal(stageOf({ status: "CONFIRMED", ...base, arrivedAt: t }), "WAITING");
  assert.equal(stageOf({ status: "CONFIRMED", arrivedAt: t, calledAt: t, inAttentionAt: null }), "CALLED");
  assert.equal(stageOf({ status: "CONFIRMED", arrivedAt: t, calledAt: t, inAttentionAt: t }), "IN_ATTENTION");
  assert.equal(stageOf({ status: "COMPLETED", arrivedAt: t, calledAt: t, inAttentionAt: t }), "COMPLETED");
  assert.equal(stageOf({ status: "NO_SHOW", ...base }), "NO_SHOW");
  assert.equal(stageOf({ status: "CANCELLED", ...base, arrivedAt: t }), "CANCELLED");
});

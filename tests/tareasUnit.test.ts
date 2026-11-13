// Sesión 7: lógica pura del módulo de Tareas (no necesita servidor ni base).
import assert from "node:assert/strict";
import test from "node:test";
import { parseTask } from "../src/lib/tasks/parse";
import { canSeeTask, isMine } from "../src/lib/tasks/visibility";
import { dueGroup, endOfWeek } from "../src/lib/tasks/dates";

const HOY = "2026-11-12"; // jueves

test("lenguaje natural: fecha, hora y tipo", () => {
  assert.deepEqual(parseTask("Llamar a Juan Pérez mañana a las 10", HOY), { title: "Llamar a Juan Pérez", date: "2026-11-13", time: "10:00", type: "CALL" });
  assert.equal(parseTask("Cobrar a María el viernes", HOY).date, "2026-11-13");
  assert.equal(parseTask("Confirmar cita 15/11", HOY).date, "2026-11-15");
  assert.equal(parseTask("Firmar consentimiento el 2 de diciembre", HOY).date, "2026-12-02");
  assert.equal(parseTask("Revisar caja hoy 18:30", HOY).time, "18:30");
  assert.equal(parseTask("Seguimiento Ana en 3 días", HOY).date, "2026-11-15");
});

test("lenguaje natural: un número suelto no se toma como hora", () => {
  const p = parseTask("Enviar presupuesto a 20 pacientes", HOY);
  assert.equal(p.title, "Enviar presupuesto a 20 pacientes");
  assert.equal(p.time, null);
  assert.equal(p.date, null);
  assert.equal(p.type, "MESSAGE");
});

test("una fecha pasada sin año se entiende como del año siguiente", () => {
  assert.equal(parseTask("Control 3/1", HOY).date, "2027-01-03");
});

test("grupos por vencimiento en hora de Chile", () => {
  const now = new Date("2026-11-12T15:00:00Z"); // 12:00 en Chile
  assert.equal(dueGroup(new Date("2026-11-11T15:00:00Z"), false, now), "vencidas");
  assert.equal(dueGroup(new Date("2026-11-12T15:00:00Z"), false, now), "hoy");
  assert.equal(dueGroup(new Date("2026-11-12T13:00:00Z"), true, now), "vencidas"); // 10:00 ya pasó
  assert.equal(dueGroup(new Date("2026-11-14T15:00:00Z"), false, now), "semana");
  assert.equal(dueGroup(new Date("2026-11-20T15:00:00Z"), false, now), "despues");
  assert.equal(dueGroup(null, false, now), "sinfecha");
  assert.equal(endOfWeek(HOY), "2026-11-15");
});

// Permisos de la secretaria después del traspaso de la sesión 8 (CAJA a quien tenía AGENDA).
const secretaria = { userId: "sec", role: "SECRETARY", permissions: ["AGENDA", "PATIENTS", "USERS", "LEADS", "CAJA", "TAREAS"] };
const doctor = { userId: "doc", role: "DOCTOR", permissions: ["AGENDA", "CLINICAL_VISITS"] };
const otroDoctor = { userId: "doc2", role: "DOCTOR", permissions: ["AGENDA", "CLINICAL_VISITS"] };
const admin = { userId: "adm", role: "ADMIN", permissions: [] as string[] };
const task = (p: Partial<{ requiredPermission: string | null; assignedToUserId: string | null; assignedRole: string | null; createdById: string | null }>) => ({
  requiredPermission: null,
  assignedToUserId: null,
  assignedRole: null,
  createdById: null,
  ...p,
});

test("permisos: la ficha sin cerrar solo la ve su profesional y el administrador", () => {
  const ficha = task({ requiredPermission: "CLINICAL_VISITS", assignedToUserId: "doc" });
  assert.equal(canSeeTask(doctor, ficha), true);
  assert.equal(canSeeTask(otroDoctor, ficha), false);
  assert.equal(canSeeTask(secretaria, ficha), false);
  assert.equal(canSeeTask(admin, ficha), true);
});

test("permisos: confirmar citas es de recepción, no del profesional aunque tenga Agenda", () => {
  const confirmar = task({ requiredPermission: "RECEPCION" });
  assert.equal(canSeeTask(secretaria, confirmar), true);
  assert.equal(canSeeTask(doctor, confirmar), false);
  assert.equal(canSeeTask(admin, confirmar), true);
});

test("permisos: cobrar es de quien maneja la caja; interesados de quien tiene LEADS", () => {
  assert.equal(canSeeTask(doctor, task({ requiredPermission: "CAJA" })), false);
  assert.equal(canSeeTask(secretaria, task({ requiredPermission: "CAJA" })), true);
  assert.equal(canSeeTask(doctor, task({ requiredPermission: "LEADS" })), false);
  assert.equal(canSeeTask(secretaria, task({ requiredPermission: "LEADS" })), true);
  assert.equal(canSeeTask(secretaria, task({ requiredPermission: "ADMIN" })), false);
});

test("Mías: asignada a mí, a mi rol o creada por mí sin asignar", () => {
  assert.equal(isMine(secretaria, task({ assignedToUserId: "sec" })), true);
  assert.equal(isMine(secretaria, task({ assignedToUserId: "doc" })), false);
  assert.equal(isMine(secretaria, task({ assignedRole: "SECRETARY" })), true);
  assert.equal(isMine(doctor, task({ assignedRole: "SECRETARY" })), false);
  assert.equal(isMine(secretaria, task({ createdById: "sec" })), true);
  assert.equal(isMine(secretaria, task({ createdById: "doc" })), false);
});

test("permisos: sin el permiso CAJA no se ven los cobros, aunque tenga Agenda (sesión 8)", () => {
  const sinCaja = { userId: "x", role: "SECRETARY", permissions: ["AGENDA"] };
  assert.equal(canSeeTask(sinCaja, task({ requiredPermission: "CAJA" })), false);
  assert.equal(canSeeTask({ userId: "c", role: "SECRETARY", permissions: ["LIQUIDACIONES"] }, task({ requiredPermission: "LIQUIDACIONES" })), true);
});

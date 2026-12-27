// Sesión 7: lógica pura del módulo de Tareas (no necesita servidor ni base).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseTask } from "../src/lib/tasks/parse";
import { canSeeTask, isMine } from "../src/lib/tasks/visibility";
import { dueGroup, endOfWeek } from "../src/lib/tasks/dates";

const HOY = "2026-11-12"; // jueves

test("lenguaje natural: fecha, hora y tipo", () => {
  assert.deepEqual(parseTask("Llamar a Juan Pérez mañana a las 10", HOY), { title: "Llamar a Juan Pérez", date: "2026-11-13", time: "10:00", type: "CALL", dateText: "mañana", timeText: "a las 10" });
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

// ── Rediseño, fase 3: tolera errores de tipeo sin tocar nombres ni palabras clínicas ──
const read = (text: string, options = {}) => {
  const p = parseTask(text, HOY, options);
  return [p.title, p.date, p.time];
};

test("escritura rápida: días, «mañana» y «a las» con errores", () => {
  assert.deepEqual(read("Llamar a Juan viernese"), ["Llamar a Juan", "2026-11-13", null]);
  assert.deepEqual(read("cobrar mñana als 10"), ["Cobrar", "2026-11-13", "10:00"]);
  assert.deepEqual(read("Revisar caja el mircoles alas 16:30"), ["Revisar caja", "2026-11-18", "16:30"]);
  assert.deepEqual(read("Llamar lunse"), ["Llamar", "2026-11-16", null]);
  assert.deepEqual(read("Llamar pasado mnana"), ["Llamar", "2026-11-14", null]);
  assert.deepEqual(read("Firmar el 2 de diciembe"), ["Firmar", "2026-12-02", null]);
  assert.equal(parseTask("lamar a Juan", HOY).type, "CALL");
});

test("escritura rápida: la captura de la clínica (als 8 … leucemica)", () => {
  assert.deepEqual(read("als 8 atender paciente por leucemica", { now: "07:10", open: "08:00", close: "20:00" }), ["Atender paciente por leucemica", HOY, "08:00"]);
});

test("escritura rápida: no toca nombres, palabras reales ni cantidades", () => {
  for (const text of ["Llamar a Domingo Pérez", "Llamar a Marta", "Escribir a Marco Lunas", "Pesar la manzana", "Imprimir partes", "Revisar lunares de Ana", "Cambiar sabana del box", "Enviar aviso a las 8 pacientes", "Contar 20 cajas", "Preparar la sala en la mañana"])
    assert.deepEqual(read(text), [text, null, null], text);
  // «juio» puede ser junio o julio: se deja como está.
  assert.equal(parseTask("Pagar 15 de juio", HOY).date, null);
  assert.equal(parseTask("Revisar 31/02", HOY).date, null);
});

test("escritura rápida: hora ambigua según el horario y la hora actual", () => {
  const hours = { open: "09:00", close: "19:00" };
  assert.deepEqual(read("Llamar a las 4", { ...hours, now: "08:00" }), ["Llamar", HOY, "16:00"]);
  assert.deepEqual(read("Llamar a las 10", { ...hours, now: "08:00" }), ["Llamar", HOY, "10:00"]);
  // Caben las dos (8:00 a 22:00): elige la próxima que no ha pasado.
  assert.deepEqual(read("Llamar a las 9", { open: "08:00", close: "22:00", now: "12:00" }), ["Llamar", HOY, "21:00"]);
  // Ya pasó y no se escribió el día: queda para mañana.
  assert.deepEqual(read("Llamar a las 10", { ...hours, now: "15:00" }), ["Llamar", "2026-11-13", "10:00"]);
  assert.deepEqual(read("Llamar el jueves a las 10", { ...hours, now: "15:00" }), ["Llamar", "2026-11-19", "10:00"]);
  assert.deepEqual(read("Llamar mañana a las 8 de la noche", hours), ["Llamar", "2026-11-13", "20:00"]);
  assert.deepEqual(read("Llamar a las tres y media", { ...hours, now: "08:00" }), ["Llamar", HOY, "15:30"]);
});

test("escritura rápida: quitar una etiqueta devuelve el texto al título", () => {
  assert.deepEqual(read("Llamar mañana a las 10", { keepDate: true }), ["Llamar mañana", null, "10:00"]);
  assert.deepEqual(read("Llamar mañana a las 10", { keepTime: true }), ["Llamar a las 10", "2026-11-13", null]);
});

test("escritura rápida: el 15, abreviado y con puntuación", () => {
  assert.equal(parseTask("Pagar arriendo el 15", HOY).date, "2026-11-15");
  assert.equal(parseTask("Pagar arriendo el 5", HOY).date, "2026-12-05");
  assert.equal(parseTask("Control 3 dic", HOY).date, "2026-12-03");
  assert.deepEqual(read("Mañana, a las 11, llamar a Rosa."), ["Llamar a Rosa.", "2026-11-13", "11:00"]);
});

test("«a las» seguido de una palabra pide un espacio; con un número puede ir pegado", () => {
  assert.equal(parseTask("Llamar a Ana a las ocho y media de la tarde", HOY).time, "20:30");
  assert.equal(parseTask("Llamar a Ana a las10", HOY).time, "10:00");
  assert.equal(parseTask("Comprar alsocho", HOY).time, null);
});

// Safari anterior a 16.4 (iPhone y iPad sin actualizar) no entiende `(?<=…)` ni `(?<!…)`: con una sola, la pantalla que la
// carga no abre. Pasó con la consulta y con las tareas. En el servidor no hay problema.
test("lo que baja al navegador no usa expresiones que un iPhone antiguo no entiende", () => {
  const root = path.join(__dirname, "../src");
  const bad = (readdirSync(root, { recursive: true }) as string[])
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.tsx?$/.test(f) && !/^(server|app\/api)\//.test(f))
    .filter((f) => readFileSync(path.join(root, f), "utf8").split(/\r?\n/).some((line) => /\(\?<[=!]/.test(line.replace(/\/\/.*$/, ""))));
  assert.deepEqual(bad, []);
});

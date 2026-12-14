// F-104 · Reglas de la Sala de kinesiología (D-225), sin base de datos.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isKine, laneOf, salaBoard, salaPlans, salaRoster, sessionTiming } from "../src/lib/sala-kine/salaKine";

const at = (hhmm: string) => `2026-12-14T${hhmm}:00.000Z`;
const appt = (id: string, doctorId: string, start: string, end: string, status = "SCHEDULED", arrivedAt: string | null = null) => ({ id, doctorId, status, arrivedAt, startAt: at(start), endAt: at(end) });

test("F-104: kines por profesión; sin ninguno registrado se muestra todo el equipo con aviso", () => {
  assert.ok(isKine("Kinesiólogo") && isKine("KINESIOLOGA") && isKine("Fisioterapeuta"));
  assert.ok(!isKine("Médico general") && !isKine(null) && !isKine(""));
  const team = [{ id: "k", profession: "Kinesióloga" }, { id: "m", profession: "Médico" }];
  assert.deepEqual(salaRoster(team), { kines: [team[0]], fallback: false });
  const noProf = [{ id: "a", profession: null }, { id: "b", profession: "Nutricionista" }];
  assert.deepEqual(salaRoster(noProf), { kines: noProf, fallback: true });
});

test("F-104: carriles según estado y llegada; las canceladas no aparecen", () => {
  assert.equal(laneOf({ status: "SCHEDULED", arrivedAt: null }), "llegar");
  assert.equal(laneOf({ status: "CONFIRMED", arrivedAt: at("10:00") }), "sala");
  assert.equal(laneOf({ status: "COMPLETED", arrivedAt: at("10:00") }), "listas");
  assert.equal(laneOf({ status: "NO_SHOW", arrivedAt: null }), "listas");
  assert.equal(laneOf({ status: "CANCELLED", arrivedAt: at("10:00") }), null);
});

test("F-104: el tablero muestra solo kines (y el elegido), ordenado por hora", () => {
  const items = [
    appt("c", "k1", "12:00", "12:45"),
    appt("a", "k1", "09:00", "09:45", "CONFIRMED", at("08:55")),
    appt("m", "med", "09:30", "10:00"),
    appt("b", "k2", "10:00", "10:45", "COMPLETED"),
    appt("x", "k2", "11:00", "11:45", "CANCELLED"),
  ];
  const ids = new Set(["k1", "k2"]);
  const all = salaBoard(items, ids, "");
  assert.deepEqual(all.day.map((a) => a.id), ["a", "b", "x", "c"], "sin el médico, por hora");
  assert.deepEqual({ llegar: all.lanes.llegar.map((a) => a.id), sala: all.lanes.sala.map((a) => a.id), listas: all.lanes.listas.map((a) => a.id) }, { llegar: ["c"], sala: ["a"], listas: ["b"] });
  const mine = salaBoard(items, ids, "k2");
  assert.deepEqual(mine.day.map((a) => a.id), ["b", "x"]);
  assert.equal(mine.lanes.llegar.length + mine.lanes.sala.length, 0);
});

test("F-104: planes de la sala y los que no tienen próxima sesión", () => {
  const plan = (id: string, doctorId: string, next: string | null) => ({ id, sessions: { nextSessionAt: next }, appointments: [{ doctorId }] });
  const plans = [plan("p1", "k1", at("15:00")), plan("p2", "k1", null), plan("p3", "med", null), plan("p4", "k2", null)];
  const ids = new Set(["k1", "k2"]);
  const all = salaPlans(plans, ids, "");
  assert.deepEqual(all.active.map((p) => p.id), ["p1", "p2", "p4"], "el plan del médico no es de la sala");
  assert.deepEqual(all.toSchedule.map((p) => p.id), ["p2", "p4"]);
  assert.deepEqual(salaPlans(plans, ids, "k1").toSchedule.map((p) => p.id), ["p2"]);
  const many = Array.from({ length: 20 }, (_, i) => plan(`q${i}`, "k1", null));
  assert.equal(salaPlans(many, ids, "").toSchedule.length, 12, "la lista de por agendar se corta en 12");
});

test("F-104: tiempos de la tarjeta: esperando, en sesión y sin cerrar", () => {
  const a = appt("a", "k1", "10:00", "10:45", "CONFIRMED", at("09:50"));
  assert.deepEqual(sessionTiming(a, new Date(at("09:58"))), { kind: "waiting", mins: 8 });
  assert.deepEqual(sessionTiming(a, new Date(at("10:15"))), { kind: "in_session", minsLeft: 30 });
  assert.deepEqual(sessionTiming(a, new Date(at("11:05"))), { kind: "unclosed", mins: 20 }, "ya no dice «esperando» después de la hora");
  assert.equal(sessionTiming({ ...a, arrivedAt: null }, new Date(at("10:15"))), null, "sin llegada no hay tiempo");
  assert.equal(sessionTiming({ ...a, status: "COMPLETED" }, new Date(at("10:15"))), null, "atendida: nada");
  assert.deepEqual(sessionTiming(a, new Date(at("10:00"))), { kind: "in_session", minsLeft: 45 }, "justo a la hora de inicio");
});

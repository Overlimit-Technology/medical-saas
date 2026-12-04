// PA17: sesiones grupales. Corre contra la base de desarrollo en MediGest Centro con pacientes de prueba propios;
// borra todo lo que crea. La prueba HTTP necesita el servidor (BASE_URL).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, weekdayOf } from "../src/lib/chileTime";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { BookingService } from "../src/server/booking/BookingService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { GroupSessionError, GroupSessionService, seatsLeft } from "../src/server/group-sessions/GroupSessionService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const stamp = Date.now();
const patients: string[] = [];
const sessions: string[] = [];
const mail: Array<{ to: string; text: string }> = [];

async function newPatient(n: number) {
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: { clinicId: CENTRO, firstName: `Grupo${n}`, lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KG${stamp}${n}`, email: `grupo${n}.${stamp}@medigest.test` },
  });
  patients.push(p.id);
  return p;
}

/** Un bloque de 60 min libre para el profesional y algún box, en un día hábil abierto desde hoy + n. */
async function freeBlock(n: number) {
  let day = addDaysToDateString(chileDateString(new Date()), n);
  while (weekdayOf(day) === 0 || (await HolidayService.closedDays(CENTRO, day, day)).has(day)) day = addDaysToDateString(day, 1);
  const clinic = await BookingService.clinicById(CENTRO);
  const slots = await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: day, days: 1, durationMinutes: 60 });
  const boxes = await prisma.box.findMany({ where: { clinicId: CENTRO, isActive: true }, select: { id: true } });
  for (const s of slots.slice().reverse()) {
    const startAt = new Date(s.startAt);
    const endAt = new Date(s.endAt);
    const busy = await prisma.appointment.findMany({ where: { clinicId: CENTRO, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { boxId: true } });
    const box = boxes.find((b) => !busy.some((x) => x.boxId === b.id));
    if (box) return { startAt, endAt, boxId: box.id, day };
  }
  throw new Error("no hay bloque libre");
}

async function newSession(n: number, capacity: number) {
  const b = await freeBlock(n);
  const s = await GroupSessionService.create({ clinicId: CENTRO, title: `Pilates prueba ${n}`, doctorId: DOCTOR, boxId: b.boxId, startAt: b.startAt, endAt: b.endAt, capacity }, ACTOR);
  sessions.push(s.id);
  return { s, b };
}

before(() => {
  setMessagingDepsForTests({
    sendEmail: async (input) => {
      mail.push({ to: input.to, text: input.text });
      return { ok: true, messageId: `m${mail.length}` };
    },
  });
});

after(async () => {
  setMessagingDepsForTests(null);
  const appts = await prisma.appointment.findMany({ where: { OR: [{ groupSessionId: { in: sessions } }, { patientId: { in: patients } }] }, select: { id: true } });
  await prisma.internalAlert.deleteMany({ where: { clinicId: CENTRO, referenceId: { in: appts.map((a) => a.id) } } }).catch(() => undefined);
  await prisma.appointment.deleteMany({ where: { id: { in: appts.map((a) => a.id) } } });
  await prisma.groupSession.deleteMany({ where: { id: { in: sessions } } });
  await prisma.outboundMessage.deleteMany({ where: { clinicId: CENTRO, patientId: { in: patients } } });
  await prisma.patient.deleteMany({ where: { id: { in: patients } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("cupos: los cancelados no ocupan; atendidos y no asistió sí", () => {
  assert.equal(seatsLeft(4, [{ status: "SCHEDULED" }, { status: "CANCELLED" }, { status: "COMPLETED" }, { status: "NO_SHOW" }]), 1);
  assert.equal(seatsLeft(2, [{ status: "CONFIRMED" }, { status: "CONFIRMED" }, { status: "SCHEDULED" }]), 0);
});

test("la sesión ocupa al profesional y al box aunque esté vacía; llena a los N; el estado de cada uno es propio", async () => {
  const { s, b } = await newSession(9, 2);
  const [p1, p2, p3] = [await newPatient(1), await newPatient(2), await newPatient(3)];
  // Vacía, ya bloquea la reserva online y una cita individual del profesional.
  const clinic = await BookingService.clinicById(CENTRO);
  const slots = await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: b.day, days: 1 });
  assert.ok(!slots.some((x) => new Date(x.startAt) < b.endAt && new Date(x.endAt) > b.startAt), "sus horas no se ofrecen sueltas");
  await assert.rejects(
    AppointmentsService.create({ clinicId: CENTRO, patientId: p3.id, doctorId: DOCTOR, boxId: b.boxId, startAt: b.startAt, endAt: b.endAt }),
    /sesión grupal «Pilates prueba 9»/,
  );

  const a1 = await GroupSessionService.addParticipant(CENTRO, s.id, p1.id, ACTOR);
  const a2 = await GroupSessionService.addParticipant(CENTRO, s.id, p2.id, ACTOR);
  await assert.rejects(GroupSessionService.addParticipant(CENTRO, s.id, p3.id, ACTOR), (e: unknown) => e instanceof GroupSessionError && /llena/.test(e.message));
  await assert.rejects(GroupSessionService.addParticipant(CENTRO, s.id, p1.id, ACTOR), /ya está inscrito/);

  // Confirmar a uno no choca con los demás de la sesión; moverlo solo, sí se impide.
  const confirmed = await AppointmentsService.update(a1.appointmentId, CENTRO, { status: "CONFIRMED" });
  assert.equal(confirmed.status, "CONFIRMED");
  const other = await prisma.appointment.findUniqueOrThrow({ where: { id: a2.appointmentId } });
  assert.equal(other.status, "SCHEDULED");
  await assert.rejects(
    AppointmentsService.update(a1.appointmentId, CENTRO, { startAt: new Date(b.startAt.getTime() + 3_600_000), endAt: new Date(b.endAt.getTime() + 3_600_000) }),
    /panel de la sesión/,
  );

  // Bajar el cupo bajo los inscritos: no. Quitar a uno libera su cupo.
  await assert.rejects(GroupSessionService.update(CENTRO, s.id, { capacity: 1 } as never, ACTOR), /no puede ser menor/);
  await GroupSessionService.removeParticipant(CENTRO, s.id, a2.appointmentId, ACTOR);
  const [view] = (await GroupSessionService.list(CENTRO, b.startAt, b.endAt)).filter((x) => x.id === s.id);
  assert.equal(view.seatsLeft, 1);
  assert.equal(view.participants.length, 1);
  await GroupSessionService.addParticipant(CENTRO, s.id, p3.id, ACTOR);
});

test("dos inscripciones a la vez para el último cupo: entra una y la otra recibe «llena»", async () => {
  const { s } = await newSession(10, 2);
  const [p1, p2, p3] = [await newPatient(4), await newPatient(5), await newPatient(6)];
  await GroupSessionService.addParticipant(CENTRO, s.id, p1.id, ACTOR);
  const results = await Promise.allSettled([GroupSessionService.addParticipant(CENTRO, s.id, p2.id, ACTOR), GroupSessionService.addParticipant(CENTRO, s.id, p3.id, ACTOR)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "gana una");
  const ko = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.match(String(ko.reason?.message), /llena/);
  assert.equal(await prisma.appointment.count({ where: { groupSessionId: s.id, status: { not: "CANCELLED" } } }), 2);
});

test("mover la sesión mueve todas las citas; cancelarla cancela y avisa a todos", async () => {
  const { s } = await newSession(11, 3);
  const [p1, p2] = [await newPatient(7), await newPatient(8)];
  await GroupSessionService.addParticipant(CENTRO, s.id, p1.id, ACTOR);
  await GroupSessionService.addParticipant(CENTRO, s.id, p2.id, ACTOR);
  await prisma.appointment.updateMany({ where: { groupSessionId: s.id }, data: { reminderSentAt: new Date() } });

  const target = await freeBlock(12);
  const r = await GroupSessionService.update(CENTRO, s.id, { startAt: target.startAt, endAt: target.endAt, boxId: target.boxId }, ACTOR);
  assert.equal(r.moved, true);
  const moved = await prisma.appointment.findMany({ where: { groupSessionId: s.id } });
  assert.equal(moved.length, 2);
  assert.ok(moved.every((a) => a.startAt.getTime() === target.startAt.getTime() && a.boxId === target.boxId && a.reminderSentAt === null));

  const c = await GroupSessionService.cancel(CENTRO, s.id, ACTOR, "Profesional enfermo");
  assert.equal(c.cancelled, 2);
  assert.equal(c.notified, 2);
  const after = await prisma.appointment.findMany({ where: { groupSessionId: s.id } });
  assert.ok(after.every((a) => a.status === "CANCELLED" && a.cancelledVia === "reception"));
  assert.ok(mail.some((m) => m.to === p1.email && /fue cancelada por la clínica/.test(m.text)), "llega el aviso");
  // Cancelada, ya no bloquea al profesional.
  const appt = await AppointmentsService.create({ clinicId: CENTRO, patientId: p1.id, doctorId: DOCTOR, boxId: target.boxId, startAt: target.startAt, endAt: target.endAt });
  assert.ok(appt.id);
});

test("HTTP: la lista de sesiones requiere sesión", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`).then(() => true).catch(() => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  const now = new Date();
  assert.equal((await fetch(`${BASE_URL}/api/group-sessions?from=${now.toISOString()}&to=${new Date(now.getTime() + 86_400_000).toISOString()}`)).status, 401);
  assert.equal((await fetch(`${BASE_URL}/api/group-sessions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
});

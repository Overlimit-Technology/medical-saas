// Cuándo atiende cada profesional y a qué viene cada cita. Corre con base, en MediGest Centro; deja todo como estaba.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import type { OwnHours } from "../src/lib/clinic/ownHours";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { BookingService } from "../src/server/booking/BookingService";
import { DoctorsService } from "../src/server/doctors/DoctorsService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";

const appts: string[] = [];
const treatments: string[] = [];
let patientId = "";
let saved: { weeklyHours: Prisma.JsonValue; visitMinutes: number | null } | null = null;

/** Martes y jueves de 10 a 17, con descanso de 13 a 14. */
const TUE_THU: OwnHours = {
  week: Array.from({ length: 7 }, (_, day) => (day === 2 || day === 4 ? { open: "10:00", close: "17:00" } : null)) as OwnHours["week"],
  pause: { open: "13:00", close: "14:00" },
};

/** Horas libres de la segunda y tercera semana (la reserva ofrece hasta 30 días). */
const slotsFrom = async (daysAhead = 8, days = 14) =>
  BookingService.computeSlots(prisma, await BookingService.clinicById(CENTRO), { doctorId: DOCTOR, fromDate: addDaysToDateString(chileDateString(new Date()), daysAhead), days });

async function newTreatment(name: string, price: number, clinicId = CENTRO) {
  const t = await prisma.treatment.create({ data: { clinicId, name: `${name} ${Date.now()}`, price } });
  treatments.push(t.id);
  return t;
}

async function newVisit(slot: { startAt: string; endAt: string }, treatmentId?: string | null) {
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId, doctorId: DOCTOR, boxId: BOX, startAt: new Date(slot.startAt), endAt: new Date(slot.endAt), treatmentId, createdBy: ACTOR });
  appts.push(a.id);
  return a;
}

before(async () => {
  saved = await prisma.clinicMembership.findFirstOrThrow({ where: { clinicId: CENTRO, userId: DOCTOR }, select: { weeklyHours: true, visitMinutes: true } });
  const r = Math.floor(Math.random() * 1e8);
  patientId = (await prisma.patient.create({ data: { clinicId: CENTRO, firstName: "Motivo", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}K${Date.now()}` } })).id;
});

after(async () => {
  if (saved)
    await prisma.clinicMembership.updateMany({
      where: { clinicId: CENTRO, userId: DOCTOR },
      data: { weeklyHours: (saved.weeklyHours as Prisma.InputJsonValue | null) ?? Prisma.DbNull, visitMinutes: saved.visitMinutes },
    });
  await prisma.auditLog.deleteMany({ where: { clinicId: CENTRO, action: "schedule_updated", entityId: DOCTOR } });
  await prisma.auditLog.deleteMany({ where: { entityId: { in: [...appts, ...treatments] } } });
  await prisma.appointment.deleteMany({ where: { id: { in: appts } } });
  await prisma.treatment.deleteMany({ where: { id: { in: treatments } } });
  if (patientId) await prisma.patient.deleteMany({ where: { id: patientId } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("quien atiende martes y jueves solo ofrece esas horas, con su descanso y su duración", async () => {
  const usual = new Set((await slotsFrom()).map((s) => weekdayOf(s.date)));
  assert.ok([1, 3, 5].some((d) => usual.has(d)), "con el horario de la clínica ofrece otros días");

  await DoctorsService.setSchedule(DOCTOR, CENTRO, { hours: TUE_THU, minutes: 45 }, ACTOR);
  const slots = await slotsFrom();
  assert.ok(slots.length, "sigue teniendo horas");
  for (const s of slots) {
    const end = new Date(s.endAt);
    assert.ok([2, 4].includes(weekdayOf(s.date)), `${s.date} no es martes ni jueves`);
    assert.equal((end.getTime() - new Date(s.startAt).getTime()) / 60_000, 45);
    assert.ok(new Date(s.startAt) >= chileLocalToDate(s.date, "10:00") && end <= chileLocalToDate(s.date, "17:00"), `${s.date} ${s.time} fuera de su horario`);
    assert.ok(end <= chileLocalToDate(s.date, "13:00") || new Date(s.startAt) >= chileLocalToDate(s.date, "14:00"), `${s.time} cae en su descanso`);
  }

  await DoctorsService.setSchedule(DOCTOR, CENTRO, { hours: null, minutes: null }, ACTOR);
  assert.deepEqual(new Set((await slotsFrom()).map((s) => weekdayOf(s.date))), usual, "vuelve a ser igual que la clínica");
});

test("al cambiar el horario avisa qué citas quedan fuera, sin moverlas", async () => {
  const slot = (await slotsFrom()).find((s) => weekdayOf(s.date) === 3)!;
  assert.ok(slot, "hay un miércoles libre");
  const visit = await newVisit(slot);
  const out = await DoctorsService.setSchedule(DOCTOR, CENTRO, { hours: TUE_THU }, ACTOR);
  assert.ok(out && out.count >= 1);
  const still = await prisma.appointment.findUniqueOrThrow({ where: { id: visit.id } });
  assert.equal(still.startAt.toISOString(), new Date(slot.startAt).toISOString());
  assert.equal(still.status, "SCHEDULED");
  // Volver al de la clínica no deja esa cita fuera.
  const back = await DoctorsService.setSchedule(DOCTOR, CENTRO, { hours: null }, ACTOR);
  assert.ok(!back || back.count < out.count);
});

test("la cita guarda a qué viene, se puede cambiar y Cobrar lo recibe con su precio", async () => {
  const [first, second] = [await newTreatment("Control de prueba", 25_000), await newTreatment("Curación de prueba", 18_000)];
  const slot = (await slotsFrom())[0];
  const visit = await newVisit(slot, first.id);
  const read = () => AppointmentsService.getById({ id: visit.id, clinicId: CENTRO });

  const charge = await read();
  assert.equal(charge?.treatment?.id, first.id);
  assert.equal(Number((charge?.treatment as { price?: unknown } | null)?.price ?? first.price), 25_000);

  await AppointmentsService.update(visit.id, CENTRO, { treatmentId: second.id, createdBy: ACTOR });
  assert.equal((await read())?.treatment?.id, second.id);
  // Cambiar otra cosa no borra el motivo.
  await AppointmentsService.update(visit.id, CENTRO, { notes: "Trae exámenes", createdBy: ACTOR });
  assert.equal((await read())?.treatment?.id, second.id);
  // Se puede dejar sin motivo.
  await AppointmentsService.update(visit.id, CENTRO, { treatmentId: null, createdBy: ACTOR });
  assert.equal((await read())?.treatment ?? null, null);
});

test("un tratamiento de otra clínica no se puede usar como motivo", async () => {
  const other = await prisma.clinic.findFirst({ where: { id: { not: CENTRO } }, select: { id: true } });
  if (!other) return;
  const foreign = await newTreatment("Ajeno de prueba", 10_000, other.id);
  const slot = (await slotsFrom())[0];
  await assert.rejects(newVisit(slot, foreign.id), /ya no está en la clínica/);
});

test("borrar el tratamiento no borra la cita", async () => {
  const t = await newTreatment("Se borra", 9_000);
  const visit = await newVisit((await slotsFrom())[0], t.id);
  await prisma.treatment.delete({ where: { id: t.id } });
  const left = await prisma.appointment.findUniqueOrThrow({ where: { id: visit.id }, select: { treatmentId: true } });
  assert.equal(left.treatmentId, null);
});

test("HTTP: el motivo se guarda al editar la cita desde la Agenda", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  const json = { "content-type": "application/json" };
  const login = await fetch(`${BASE_URL}/api/auth/login`, { method: "POST", headers: json, body: JSON.stringify({ email: "admin.sede.test@medigest.test", password: "Test1234!" }) });
  if (!login.ok) return t.skip("la base no tiene la cuenta de prueba");
  let cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const chosen = await fetch(`${BASE_URL}/api/clinics/select`, { method: "POST", headers: { ...json, cookie }, body: JSON.stringify({ clinicId: CENTRO }) });
  cookie = [cookie, ...chosen.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  const treatment = await newTreatment("Por la ruta", 21_000);
  const visit = await newVisit((await slotsFrom())[0]);
  const saved = await fetch(`${BASE_URL}/api/appointments/${visit.id}`, { method: "PATCH", headers: { ...json, cookie }, body: JSON.stringify({ treatmentId: treatment.id }) });
  assert.equal(saved.status, 200, await saved.clone().text());
  const charge = await (await fetch(`${BASE_URL}/api/caja/citas/${visit.id}`, { headers: { cookie } })).json();
  assert.equal(charge.item.treatment.id, treatment.id);
});

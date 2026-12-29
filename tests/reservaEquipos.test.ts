// F-011: la reserva por internet, el cambio de hora del paciente y la lista de espera respetan salas, equipos y boxes.
// Corre contra la base local con una sede propia que se borra al final. Ejecutar: npm run test:reserva-equipos
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "../src/lib/chileTime";
import { prisma } from "../src/lib/prisma";
import { SelfService } from "../src/server/appointments/SelfService";
import { BookingService, type PublicClinic } from "../src/server/booking/BookingService";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { closeBusForTests } from "../src/server/realtime/bus";
import { ResourceService } from "../src/server/resources/ResourceService";
import { WaitlistService } from "../src/server/waitlist/WaitlistService";

if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Esta prueba solo corre contra una base local (DATABASE_URL).");

const tag = `equipos-${randomBytes(4).toString("hex")}`;
const day = addDaysToDateString(chileDateString(new Date()), 10);
const at = (time: string) => chileLocalToDate(day, time);
const half = (time: string) => ({ startAt: at(time), endAt: new Date(at(time).getTime() + 30 * 60_000) });
let clinic: PublicClinic;
let ana = "", beto = "", laser = "", salaA = "", salaB = "", tratamiento = "";
const boxes: string[] = [];
const RUNS = ["11.111.111-1", "22.222.222-2", "7.654.321-6", "9.876.543-3"];
const who = (n: number) => ({ firstName: `Persona${n}`, lastName: "Prueba", run: RUNS[n], phone: "+56 9 1234 5678" });
const book = (n: number, doctorId: string, time: string, treatmentId?: string) => BookingService.book({ clinic, doctorId, treatmentId, startAt: at(time).toISOString(), patient: who(n) });
const saved = (id: string) => prisma.appointment.findUniqueOrThrow({ where: { id }, include: { resources: { select: { resourceId: true } } } });
const person = async (name: string) =>
  (
    await prisma.user.create({
      data: { email: `${tag}-${name}@medigest.test`, passwordHash: "x", role: "DOCTOR", profile: { create: { firstName: name, lastName: "Prueba" } }, clinicMemberships: { create: { clinicId: clinic.clinicId } }, doctorProfile: { create: { rut: `${tag}-${name}`, rutNormalized: `${tag}${name}`, isActive: true } } },
    })
  ).id;

before(async () => {
  setMessagingDepsForTests({ sendEmail: async () => ({ ok: true, messageId: "x" }), sendWhatsApp: async () => "x" } as never);
  const weeklyHours = Array.from({ length: 7 }, () => ({ open: "08:00", close: "20:00" }));
  const c = await prisma.clinic.create({ data: { name: tag, city: "Santiago", weeklyHours } });
  clinic = await BookingService.clinicById(c.id);
  [ana, beto] = [await person("Ana"), await person("Beto")];
  for (const name of ["Box 1", "Box 2", "Box 3"]) boxes.push((await prisma.box.create({ data: { clinicId: c.id, name } })).id);
  const make = async (name: string, kind: string) => (await prisma.resource.create({ data: { clinicId: c.id, name, kind } })).id;
  [laser, salaA, salaB] = [await make("Láser", "EQUIPMENT"), await make("Sala A", "ROOM"), await make("Sala B", "ROOM")];
  tratamiento = (await prisma.treatment.create({ data: { clinicId: c.id, name: "Depilación láser", price: 10000 } })).id;
  await ResourceService.setTreatmentRequirements(c.id, tratamiento, [[laser], [salaA, salaB]], ana);
});

after(async () => {
  setMessagingDepsForTests(null);
  const clinicId = clinic.clinicId;
  await prisma.outboundMessage.deleteMany({ where: { clinicId } });
  await prisma.internalAlert.deleteMany({ where: { clinicId } });
  await prisma.groupSession.deleteMany({ where: { clinicId } });
  await prisma.appointment.deleteMany({ where: { clinicId } });
  await prisma.auditLog.deleteMany({ where: { clinicId } });
  await prisma.patient.deleteMany({ where: { clinicId } });
  await prisma.treatment.deleteMany({ where: { clinicId } });
  await prisma.resource.deleteMany({ where: { clinicId } });
  await prisma.box.deleteMany({ where: { clinicId } });
  await prisma.whatsAppTemplate.deleteMany({ where: { clinicId } });
  await prisma.clinicSettings.deleteMany({ where: { clinicId } });
  await prisma.clinicMembership.deleteMany({ where: { clinicId } });
  await prisma.user.deleteMany({ where: { id: { in: [ana, beto] } } });
  await prisma.clinic.deleteMany({ where: { id: clinicId } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("reservar por internet toma el equipo y una sala, y esa hora ya no ofrece el mismo motivo", async () => {
  const a = await saved((await book(0, ana, "10:00", tratamiento)).appointmentId);
  assert.deepEqual(a.resources.map((r) => r.resourceId).sort(), [laser, salaA].sort());

  const slots = await BookingService.getSlots(clinic, { doctorId: beto, fromDate: day, days: 1 });
  const slot = (time: string) => slots.find((s) => s.time === time)!;
  assert.deepEqual(slot("10:00").full, [tratamiento]);
  assert.equal(slot("10:30").full, undefined);
  assert.ok(slots.every((s) => !("boxId" in s)), "el box no se publica");

  await assert.rejects(book(1, beto, "10:00", tratamiento), /no está libre lo que se necesita/);
  assert.equal(await prisma.patient.count({ where: { clinicId: clinic.clinicId } }), 1, "no deja un paciente a medias");
  const b = await saved((await book(1, beto, "10:00")).appointmentId);
  assert.equal(b.resources.length, 0, "sin ese motivo, la hora sirve");
  assert.notEqual(b.boxId, a.boxId);
});

test("el box de una sesión grupal no se asigna a una reserva", async () => {
  await prisma.groupSession.create({ data: { clinicId: clinic.clinicId, title: "Pilates", doctorId: beto, boxId: boxes[0], capacity: 5, ...half("12:00") } as never });
  assert.equal((await saved((await book(2, ana, "12:00")).appointmentId)).boxId, boxes[1]);
  // Lista de espera: el mismo cálculo.
  await prisma.groupSession.create({ data: { clinicId: clinic.clinicId, title: "Pilates", doctorId: beto, boxId: boxes[0], capacity: 5, ...half("13:00") } as never });
  assert.deepEqual(await WaitlistService.slotStillFree({ clinicId: clinic.clinicId, doctorId: ana, ...half("13:00") }), { boxId: boxes[1] });
});

test("al cambiar la hora, el paciente solo ve horas con su equipo libre y puede quedar en la otra sala", async () => {
  const mine = await saved((await book(3, ana, "15:00", tratamiento)).appointmentId);
  const scope = { clinicId: clinic.clinicId, patientId: mine.patientId };
  // A las 16:00 el láser lo usa otra cita; a las 17:00 solo está ocupada la Sala A.
  const other = (await prisma.patient.findFirstOrThrow({ where: { clinicId: clinic.clinicId, id: { not: mine.patientId } } })).id;
  for (const [time, resourceId] of [["16:00", laser], ["17:00", salaA]] as const)
    await prisma.appointment.create({ data: { clinicId: clinic.clinicId, patientId: other, doctorId: beto, boxId: boxes[2], ...half(time), resources: { create: { resourceId } } } });

  const { slots } = await SelfService.slots(scope, mine.id, { fromDate: day, days: 1 });
  const times = slots.map((s) => s.time);
  assert.ok(!times.includes("16:00") && !times.includes("10:00"), "el equipo está ocupado");
  assert.ok(times.includes("15:30") && times.includes("17:00"));
  await assert.rejects(SelfService.reschedule(scope, mine.id, { newStartAt: at("16:00").toISOString() }, "portal"), /se acaba de ocupar/);
  await SelfService.reschedule(scope, mine.id, { newStartAt: at("17:00").toISOString() }, "portal");
  const moved = await saved(mine.id);
  assert.equal(moved.startAt.toISOString(), at("17:00").toISOString());
  assert.equal(moved.boxId, mine.boxId, "conserva su box si está libre");
  assert.deepEqual(moved.resources.map((r) => r.resourceId).sort(), [laser, salaB].sort());
});

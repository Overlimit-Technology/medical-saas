// PA08: citas por videollamada contra la base local, con una sede propia que se borra al final. Ningún correo sale de verdad.
// Ejecutar: npm run test:videollamada
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "../src/lib/chileTime";
import { prisma } from "../src/lib/prisma";
import { loadActionPage } from "../src/server/appointments/AppointmentActions";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { sendAppointmentReminders } from "../src/server/notifications/AppointmentReminders";
import { invalidateEntitlements } from "../src/server/plans/EntitlementsService";
import { closeBusForTests } from "../src/server/realtime/bus";
import { VideoCallService } from "../src/server/video/VideoCallService";

if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Esta prueba solo corre contra una base local (DATABASE_URL).");

const tag = `video-${randomBytes(4).toString("hex")}`;
const ROOM = "https://meet.google.com/aaa-bbbb-ccc";
const NEW_ROOM = "https://meet.google.com/zzz-yyyy-xxx";
const ZOOM = "https://us02web.zoom.us/j/999";
let clinicId = "", ana = "", beto = "", patientId = "", boxId = "";
const mail: string[] = [];
const link = async (id: string) => (await prisma.appointment.findUniqueOrThrow({ where: { id } })).videoLink;
const day = (n: number) => addDaysToDateString(chileDateString(new Date()), n);
const at = (n: number, time: string) => chileLocalToDate(day(n), time);
const book = (n: number, time: string, extra: Record<string, unknown> = {}) =>
  AppointmentsService.create({ clinicId, patientId, doctorId: ana, boxId, startAt: at(n, time), endAt: new Date(at(n, time).getTime() + 30 * 60_000), ...extra });

const person = async (name: string) =>
  (await prisma.user.create({ data: { email: `${tag}-${name}@medigest.test`, passwordHash: "x", role: "DOCTOR", profile: { create: { firstName: name, lastName: "Prueba" } }, clinicMemberships: { create: { clinicId } } } })).id;

before(async () => {
  setMessagingDepsForTests({
    sendEmail: async (m: { html: string }) => (mail.push(m.html), { ok: true, messageId: `m${mail.length}` }),
    sendWhatsApp: async () => { throw new Error("no debería salir por WhatsApp"); },
  } as never);
  const week = Array.from({ length: 7 }, () => ({ open: "08:00", close: "20:00" }));
  clinicId = (await prisma.clinic.create({ data: { name: tag, city: "Santiago", weeklyHours: week } })).id;
  [ana, beto] = [await person("Ana"), await person("Beto")];
  boxId = (await prisma.box.create({ data: { clinicId, name: "Box 1" } })).id;
  patientId = (await prisma.patient.create({ data: { clinicId, firstName: "Paula", lastName: "Prueba", run: "11.111.111-1", runNormalized: "111111111", email: `${tag}@medigest.test` } })).id;
});

after(async () => {
  setMessagingDepsForTests(null);
  await prisma.outboundMessage.deleteMany({ where: { clinicId } });
  await prisma.appointment.deleteMany({ where: { clinicId } });
  await prisma.auditLog.deleteMany({ where: { clinicId } });
  await prisma.patient.deleteMany({ where: { clinicId } });
  await prisma.box.deleteMany({ where: { clinicId } });
  await prisma.whatsAppTemplate.deleteMany({ where: { clinicId } });
  await prisma.clinicSubscription.deleteMany({ where: { clinicId } });
  await prisma.clinicSettings.deleteMany({ where: { clinicId } });
  await prisma.clinicMembership.deleteMany({ where: { clinicId } });
  await prisma.user.deleteMany({ where: { id: { in: [ana, beto] } } });
  await prisma.clinic.deleteMany({ where: { id: clinicId } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("sin enlace fijo hay que escribir uno; con enlace fijo se usa ese", async () => {
  await assert.rejects(book(20, "09:00", { video: true }), /todavía no tiene un enlace/);
  assert.equal((await book(20, "09:00", { video: true, videoLink: "us02web.zoom.us/j/999" })).videoLink, ZOOM);
  await assert.rejects(book(20, "10:00", { video: true, videoLink: "javascript:alert(1)" }), /no sirve/);
  await VideoCallService.setRoom(clinicId, ana, ROOM, ana);
  assert.equal((await book(20, "10:00", { video: true })).videoLink, ROOM);
  assert.equal((await book(20, "11:00")).videoLink, null, "sin pedirlo, la cita es presencial");
});

test("cambiar el enlace fijo actualiza las citas que lo usan y respeta las que tienen otro", async () => {
  const saved = await VideoCallService.setRoom(clinicId, ana, NEW_ROOM, ana);
  assert.deepEqual(saved, { link: NEW_ROOM, moved: 1 });
  const rows = await prisma.appointment.findMany({ where: { clinicId }, orderBy: { startAt: "asc" }, select: { videoLink: true } });
  assert.deepEqual(rows.map((r) => r.videoLink), [ZOOM, NEW_ROOM, null]);
});

test("al pasar la cita a otra persona, el paciente no queda con la sala de la anterior", async () => {
  const a = await book(21, "09:00", { video: true });
  await assert.rejects(AppointmentsService.update(a.id, clinicId, { doctorId: beto }), /todavía no tiene un enlace/);
  assert.equal(await link(a.id), NEW_ROOM);
  await VideoCallService.setRoom(clinicId, beto, ROOM, beto);
  await AppointmentsService.update(a.id, clinicId, { doctorId: beto });
  assert.equal(await link(a.id), ROOM);
  await AppointmentsService.update(a.id, clinicId, { status: "CONFIRMED" });
  assert.equal(await link(a.id), ROOM, "confirmar no la cambia");
  await AppointmentsService.update(a.id, clinicId, { video: false });
  assert.equal(await link(a.id), null);
});

test("el recordatorio lleva el enlace, y la página del paciente sirve aunque la cita ya haya partido", async () => {
  const a = await book(1, "15:00", { video: true });
  const done = await sendAppointmentReminders({ origin: "http://localhost", clinicId, appointmentIds: [a.id] });
  assert.equal(done.processed, 1);
  assert.ok(mail.at(-1)!.includes(NEW_ROOM));
  const token = mail.at(-1)!.match(/\/cita\/([\w-]+\.[\w-]+)/)![1];
  const late = await loadActionPage(token, new Date(at(1, "15:10")));
  assert.equal(late.appointments[0].videoLink, NEW_ROOM);
  assert.equal(late.appointments[0].canAct, false);
});

test("un plan sin telemedicina no la enciende, pero lo ya agendado se puede mover", async () => {
  const a = await book(22, "09:00", { video: true });
  await prisma.clinicSubscription.create({ data: { clinicId, planKey: "consulta", grandfathered: false } });
  invalidateEntitlements(clinicId);
  await assert.rejects(book(22, "10:00", { video: true }), /disponible desde el plan Plus/);
  await assert.rejects(VideoCallService.setRoom(clinicId, ana, ROOM, ana), /disponible desde el plan Plus/);
  await AppointmentsService.update(a.id, clinicId, { startAt: at(22, "12:00"), endAt: at(22, "12:30"), video: true });
  assert.equal(await link(a.id), NEW_ROOM);
});

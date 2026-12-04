// PA02: recordatorio con enlace firmado; el paciente confirma o cancela y la agenda lo muestra con el canal.
// Corre contra la base de desarrollo con una sede de prueba propia (sin WhatsApp: el aviso sale por correo simulado).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "../src/lib/chileTime";
import { createActionToken, readActionToken } from "../src/server/appointments/actionLink";
import { AppointmentActionError, actOnAppointment, loadActionPage } from "../src/server/appointments/AppointmentActions";
import { reminderRange, sendAppointmentReminders } from "../src/server/notifications/AppointmentReminders";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { visibleState } from "../src/presentation/agenda/nueva/types";
import { listenUrl } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const stamp = Date.now();
let clinicId = "";
let patientId = "";
const mail: Array<{ to: string; subject: string; text: string; html: string }> = [];
const wa: unknown[] = [];

async function appt(day: string, time: string, extra: Record<string, unknown> = {}) {
  const startAt = chileLocalToDate(day, time);
  return prisma.appointment.create({
    data: { clinicId, patientId, doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), notes: "Prueba PA02", ...extra },
  });
}

const tokenFrom = (html: string) => {
  const m = html.match(/\/cita\/([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/);
  assert.ok(m, "el correo trae el enlace /cita/<token>");
  return m[1];
};

before(async () => {
  setMessagingDepsForTests({
    sendEmail: async (input) => {
      mail.push(input);
      return { ok: true, messageId: `mail-${mail.length}` };
    },
    sendWhatsApp: async (input) => {
      wa.push(input);
      return `wamid.${wa.length}`;
    },
  });
  const clinic = await prisma.clinic.create({ data: { name: `zz Confirmaciones ${stamp}`, city: "Santiago", phone: "+56 2 2345 6789" } });
  clinicId = clinic.id;
  const n = Math.floor(Math.random() * 1e8);
  const patient = await prisma.patient.create({
    data: { clinicId, firstName: "Paula", lastName: `Prueba ${n}`, run: `${n}-K`, runNormalized: `${n}K${stamp}`, email: "paula.prueba@medigest.test" },
  });
  patientId = patient.id;
});

after(async () => {
  setMessagingDepsForTests(null);
  if (clinicId) {
    await prisma.outboundMessage.deleteMany({ where: { clinicId } });
    await prisma.appointment.deleteMany({ where: { clinicId } });
    await prisma.auditLog.deleteMany({ where: { clinicId } }).catch(() => undefined);
    await prisma.patient.deleteMany({ where: { clinicId } });
    await prisma.whatsAppTemplate.deleteMany({ where: { clinicId } });
    await prisma.clinicSettings.deleteMany({ where: { clinicId } });
    await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

// ---------- Unitarias ----------

test("enlace: firma, vence y rechaza cambios", () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = createActionToken({ c: "c1", p: "p1", d: "2026-12-05", exp });
  assert.deepEqual(readActionToken(token), { c: "c1", p: "p1", d: "2026-12-05", exp });
  // Vencido.
  assert.equal(readActionToken(token, (exp + 1) * 1000), null);
  // Cuerpo cambiado (otro paciente) con la firma original.
  const [, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ c: "c1", p: "p2", d: "2026-12-05", exp })).toString("base64url");
  assert.equal(readActionToken(`${forged}.${sig}`), null);
  // Basura.
  for (const bad of ["", "abc", "a.b", `${token}x`, "x".repeat(700)]) assert.equal(readActionToken(bad), null);
  // No lleva datos personales: solo ids y el día.
  const body = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  assert.deepEqual(Object.keys(body).sort(), ["c", "d", "exp", "p"]);
});

test("agenda: la marca dice por dónde confirmó o canceló el paciente", () => {
  const base = { startAt: new Date(Date.now() + 86_400_000).toISOString(), endAt: new Date(Date.now() + 90_000_000).toISOString() };
  const label = (o: Record<string, unknown>) => visibleState({ ...base, ...o } as never, new Date()).label;
  assert.equal(label({ status: "CONFIRMED", confirmedVia: "whatsapp" }), "Confirmó por WhatsApp");
  assert.equal(label({ status: "CONFIRMED", confirmedVia: "email" }), "Confirmó por correo");
  assert.equal(label({ status: "CONFIRMED", confirmedVia: "reception" }), "Confirmada");
  assert.equal(label({ status: "CANCELLED", cancelledVia: "link" }), "Canceló por el enlace");
});

test("tiempo real: LISTEN nunca va por el pooler", () => {
  const direct = "postgresql://u:p@ep-x.c-4.aws.neon.tech/db?sslmode=require";
  const pooled = "postgresql://u:p@ep-x-pooler.c-4.aws.neon.tech/db?sslmode=require";
  assert.equal(listenUrl({ DIRECT_URL: pooled, DATABASE_URL: direct }), direct);
  assert.equal(listenUrl({ DIRECT_URL: direct, DATABASE_URL: pooled }), direct);
  assert.match(listenUrl({ DATABASE_URL: pooled }) ?? "", /@ep-x\.c-4\.aws\.neon\.tech\//);
  assert.match(listenUrl({ DATABASE_URL: "postgresql://u:p@db.local:6543/db?pgbouncer=true" }) ?? "", /^(?!.*pgbouncer)/);
  assert.equal(listenUrl({}), null);
});

// ---------- Contra la base ----------

test("recordatorio: dos citas el mismo día van en un solo mensaje con el enlace", async () => {
  const day = reminderRange(new Date()).day;
  const a1 = await appt(day, "10:00");
  const a2 = await appt(day, "11:30");
  const before = mail.length;
  const r = await sendAppointmentReminders({ origin: "http://localhost", clinicId, appointmentIds: [a1.id, a2.id] });
  assert.equal(r.processed, 2);
  assert.equal(mail.length - before, 1, "un solo correo para las dos citas");
  const sent = mail.at(-1)!;
  assert.equal(sent.to, "paula.prueba@medigest.test");
  assert.match(sent.html, /10:00 y 11:30/);
  const token = tokenFrom(sent.html);

  const page = await loadActionPage(token);
  assert.equal(page.patientFirstName, "Paula");
  assert.deepEqual(page.appointments.map((a) => a.id), [a1.id, a2.id]);
  assert.ok(page.appointments.every((a) => a.canAct));
  // Nada clínico ni de contacto en la página pública.
  assert.doesNotMatch(JSON.stringify(page), /paula\.prueba|Prueba PA02|run/i);

  // Una segunda corrida no repite el aviso.
  const again = await sendAppointmentReminders({ origin: "http://localhost", clinicId, appointmentIds: [a1.id, a2.id] });
  assert.equal(again.processed, 0);

  // Confirmar: cambia el estado, guarda el canal y deja auditoría sin usuario del equipo.
  const c = await actOnAppointment(token, a1.id, "confirm", { ip: "203.0.113.9", userAgent: "prueba" });
  assert.equal(c.status, "CONFIRMED");
  assert.equal(c.changed, true);
  const row1 = await prisma.appointment.findUniqueOrThrow({ where: { id: a1.id } });
  assert.equal(row1.status, "CONFIRMED");
  assert.equal(row1.confirmedVia, "email");
  assert.ok(row1.confirmedAt);
  const audit = await prisma.auditLog.findFirst({ where: { clinicId, entityId: a1.id, action: "appointment_confirmed_by_patient" } });
  assert.ok(audit, "queda en la auditoría");
  assert.equal(audit.actorId, null);
  assert.match(audit.summary ?? "", /correo/);
  // Confirmar dos veces no falla ni duplica.
  const twice = await actOnAppointment(token, a1.id, "confirm");
  assert.equal(twice.changed, false);

  // Cancelar la segunda.
  const k = await actOnAppointment(token, a2.id, "cancel");
  assert.equal(k.status, "CANCELLED");
  const row2 = await prisma.appointment.findUniqueOrThrow({ where: { id: a2.id } });
  assert.equal(row2.status, "CANCELLED");
  assert.equal(row2.cancelledVia, "email");
  await assert.rejects(actOnAppointment(token, a2.id, "confirm"), (e: unknown) => e instanceof AppointmentActionError && e.status === 409);
});

test("enlace: no sirve para citas de otro día, de otro paciente ni ya empezadas", async () => {
  const day = addDaysToDateString(reminderRange(new Date()).day, 1);
  const mine = await appt(day, "09:00");
  const otherDay = await appt(addDaysToDateString(day, 1), "09:00");
  const token = createActionToken({ c: clinicId, p: patientId, d: day, exp: Math.floor(mine.startAt.getTime() / 1000) });

  await assert.rejects(actOnAppointment(token, otherDay.id, "cancel"), (e: unknown) => e instanceof AppointmentActionError && e.status === 404);
  const foreign = createActionToken({ c: clinicId, p: "otro-paciente", d: day, exp: Math.floor(mine.startAt.getTime() / 1000) });
  await assert.rejects(actOnAppointment(foreign, mine.id, "confirm"), (e: unknown) => e instanceof AppointmentActionError && e.status === 404);
  await assert.rejects(loadActionPage(`${token}x`), (e: unknown) => e instanceof AppointmentActionError && e.status === 404);

  // Ya empezó: el token se arma con un vencimiento posterior para probar solo la regla de la cita.
  const late = createActionToken({ c: clinicId, p: patientId, d: day, exp: Math.floor(mine.startAt.getTime() / 1000) + 7200 });
  await assert.rejects(
    actOnAppointment(late, mine.id, "confirm", {}, new Date(mine.startAt.getTime() + 60_000)),
    (e: unknown) => e instanceof AppointmentActionError && e.status === 409,
  );
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: mine.id } })).status, "SCHEDULED");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: otherDay.id } })).status, "SCHEDULED");
});

test("recepción: confirmar o cancelar desde la agenda deja «recepción» como canal", async (t) => {
  // En la sede del seed (el doctor es de ahí); se borra al terminar.
  const day = addDaysToDateString(reminderRange(new Date()).day, 3);
  const startAt = chileLocalToDate(day, "15:00");
  const a = await prisma.appointment.create({
    data: { clinicId: CENTRO, patientId: "seed_cm_pat_ctro_18", doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), notes: "Prueba PA02" },
  });
  t.after(() => prisma.appointment.delete({ where: { id: a.id } }).then(() => undefined).catch(() => undefined));
  await AppointmentsService.update(a.id, CENTRO, { status: "CONFIRMED" });
  let row = await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } });
  assert.equal(row.confirmedVia, "reception");
  await AppointmentsService.update(a.id, CENTRO, { status: "SCHEDULED" });
  row = await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } });
  assert.equal(row.confirmedVia, null);
  assert.equal(row.confirmedAt, null);
});

test("horas propias: con 4 horas antes solo entra lo que empieza dentro de 4 horas (modo cada 5 min)", async () => {
  await prisma.clinicSettings.upsert({ where: { clinicId }, create: { clinicId, reminderHoursBefore: 4 }, update: { reminderHoursBefore: 4 } });
  const now = new Date();
  const mk = async (ms: number) => {
    const startAt = new Date(now.getTime() + ms);
    return prisma.appointment.create({
      data: { clinicId, patientId, doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), notes: "Prueba PA02 horas" },
    });
  };
  const soon = await mk(3 * 3_600_000);
  const later = await mk(6 * 3_600_000);
  const r = await sendAppointmentReminders({ now, origin: "http://localhost", clinicId, appointmentIds: [soon.id, later.id], only: "hourly" });
  assert.equal(r.processed, 1);
  assert.ok((await prisma.appointment.findUniqueOrThrow({ where: { id: soon.id } })).reminderSentAt);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: later.id } })).reminderSentAt, null);
  // El modo cada 5 min no toca a las sedes con «el día anterior».
  await prisma.clinicSettings.update({ where: { clinicId }, data: { reminderHoursBefore: 24 } });
  const tomorrow = await appt(reminderRange(now).day, "16:00");
  const none = await sendAppointmentReminders({ now, origin: "http://localhost", clinicId, appointmentIds: [tomorrow.id], only: "hourly" });
  assert.equal(none.processed, 0);
  assert.equal(chileDateString(tomorrow.startAt), reminderRange(now).day);
});

test("HTTP: POST /api/public/cita/[token] confirma; token alterado 404; datos malos 400", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`).then(() => true).catch(() => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  const day = addDaysToDateString(reminderRange(new Date()).day, 2);
  const a = await appt(day, "12:00");
  const token = createActionToken({ c: clinicId, p: patientId, d: day, exp: Math.floor(a.startAt.getTime() / 1000) });
  const post = (tk: string, body: unknown) =>
    fetch(`${BASE_URL}/api/public/cita/${tk}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  assert.equal((await post(token, { appointmentId: a.id, action: "borrar" })).status, 400);
  assert.equal((await post(`${token}x`, { appointmentId: a.id, action: "confirm" })).status, 404);
  const ok = await post(token, { appointmentId: a.id, action: "confirm" });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { status: string }).status, "CONFIRMED");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).confirmedVia, "email");

  const page = await fetch(`${BASE_URL}/cita/${token}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Paula/);
});

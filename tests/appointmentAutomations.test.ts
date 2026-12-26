// OP01: automatizaciones de citas. Corre contra la base de desarrollo en MediGest Centro con pacientes de prueba
// propios, a las 21:00 (fuera del horario de la sede), y borra todo lo que crea. El correo se captura (no sale).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { AppointmentAutomationService, candidateWhere } from "../src/server/automations/AppointmentAutomationService";
import { automationInputSchema, describeAutomation, fillTitle } from "../src/lib/automations/appointmentAutomations";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const stamp = Date.now();
const patients: string[] = [];
const rules: string[] = [];
const mail: Array<{ to: string; text: string }> = [];

async function newPatient(n: number) {
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: { clinicId: CENTRO, firstName: `Auto${n}`, lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KA${stamp}${n}`, email: `auto${n}.${stamp}@medigest.test` },
  });
  patients.push(p.id);
  return p;
}

/** 21:00–21:30 de un día hábil abierto, n días adelante. */
async function evening(n: number, hhmm = "21:00") {
  let day = addDaysToDateString(chileDateString(new Date()), n);
  while (weekdayOf(day) === 0 || (await HolidayService.closedDays(CENTRO, day, day)).has(day)) day = addDaysToDateString(day, 1);
  const startAt = chileLocalToDate(day, hhmm);
  return { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000) };
}

async function rule(input: Parameters<typeof AppointmentAutomationService.create>[1]) {
  const r = await AppointmentAutomationService.create(CENTRO, { ...input, name: `${input.name} ${stamp}` }, ACTOR);
  rules.push(r.id);
  return r;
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
  const appts = await prisma.appointment.findMany({ where: { patientId: { in: patients } }, select: { id: true } });
  const ids = appts.map((a) => a.id);
  await prisma.task.deleteMany({ where: { clinicId: CENTRO, OR: [{ appointmentId: { in: ids } }, { ruleKey: { in: rules.map((r) => `AUTO:${r}`) } }] } });
  await prisma.internalAlert.deleteMany({ where: { clinicId: CENTRO, referenceId: { in: ids } } }).catch(() => undefined);
  await prisma.appointmentAutomation.deleteMany({ where: { id: { in: rules } } });
  await prisma.appointment.deleteMany({ where: { id: { in: ids } } });
  await prisma.outboundMessage.deleteMany({ where: { clinicId: CENTRO, patientId: { in: patients } } });
  await prisma.patient.deleteMany({ where: { id: { in: patients } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("validación y texto de las reglas", () => {
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "no_show", action: "message", config: { template: "recordatorio_cita" } }), /no hay un mensaje/);
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "unconfirmed_before", offsetHours: 0, action: "task" }), /cuántas horas/);
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "cancelled", offsetHours: 3, action: "task" }), /al instante/);
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "cancelled", action: "alert", config: {} }), /a quién avisar/);
  const ok = automationInputSchema.parse({ name: " Llamar ", trigger: "unconfirmed_before", offsetHours: 24, action: "task", config: { assign: "SECRETARY" } });
  assert.equal(ok.name, "Llamar");
  assert.equal(describeAutomation({ trigger: "unconfirmed_before", offsetHours: 24, action: "task", config: { assign: "SECRETARY" } }), "Cuando faltan 24 horas y la cita sigue sin confirmar, crear una tarea para recepción.");
  assert.equal(fillTitle("Llamar a {paciente} ({hora}) {otro}", { paciente: "Ana P", hora: "10:00" }), "Llamar a Ana P (10:00) {otro}");
  assert.equal(candidateWhere({ clinicId: CENTRO, trigger: "consent_unsigned", offsetHours: 0, activeSince: new Date() }, new Date()), null);
});

test("al agendar: una sola tarea por regla y cita, aunque corra dos veces a la vez", async () => {
  const r = await rule({ name: "Revisar cita nueva", trigger: "created", action: "task", config: { assign: "doctor", dueHours: 4, title: "Revisar a {paciente} ({fecha} {hora})" } });
  const p = await newPatient(1);
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, boxId: BOX, ...(await evening(9)) });
  // El cambio en la agenda ya la corrió; dos barridos más en paralelo no duplican.
  await Promise.all([AppointmentAutomationService.sweep({ clinicId: CENTRO }), AppointmentAutomationService.sweep({ clinicId: CENTRO })]);
  const tasks = await prisma.task.findMany({ where: { clinicId: CENTRO, ruleKey: `AUTO:${r.id}` } });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].appointmentId, a.id);
  assert.equal(tasks[0].assignedToUserId, DOCTOR);
  assert.match(tasks[0].title, /^Revisar a Auto1 Prueba \(/);
  const runs = await AppointmentAutomationService.runs(CENTRO, r.id);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "DONE");
  assert.equal(runs[0].taskId, tasks[0].id);
  // Una regla nueva no actúa sobre citas que ya existían antes de encenderla.
  const late = await rule({ name: "Tarde", trigger: "created", action: "task", config: {} });
  await AppointmentAutomationService.sweep({ clinicId: CENTRO });
  assert.equal(await prisma.automationRun.count({ where: { automationId: late.id } }), 0);
});

test("sin confirmar X horas antes: manda el recordatorio una vez, cuando entra en la ventana", async () => {
  const r = await rule({ name: "Recordar sin confirmar", trigger: "unconfirmed_before", offsetHours: 48, action: "message", config: { template: "recordatorio_cita" } });
  const p = await newPatient(2);
  const slot = await evening(5);
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, boxId: BOX, ...slot });
  // Todavía falta más de 48 h: nada.
  await AppointmentAutomationService.sweep({ clinicId: CENTRO, now: new Date(slot.startAt.getTime() - 60 * 3_600_000) });
  assert.equal(await prisma.automationRun.count({ where: { automationId: r.id, appointmentId: a.id } }), 0);
  // Dentro de la ventana: actúa una vez, aunque el barrido se repita.
  const inWindow = new Date(slot.startAt.getTime() - 40 * 3_600_000);
  await AppointmentAutomationService.sweep({ clinicId: CENTRO, now: inWindow });
  await AppointmentAutomationService.sweep({ clinicId: CENTRO, now: new Date(inWindow.getTime() + 600_000) });
  // Solo esta cita: la base puede tener otras sin confirmar en los mismos días.
  const runs = await prisma.automationRun.findMany({ where: { automationId: r.id, appointmentId: a.id } });
  assert.equal(runs.length, 1);
  assert.ok(["DONE", "SKIPPED"].includes(runs[0].status), `${runs[0].status}: ${runs[0].detail}`);
  if (runs[0].status === "DONE") assert.ok(mail.some((m) => m.to === p.email && /te recordamos tu cita/.test(m.text)));
  // Si la confirma, ya no cumple (otra cita confirmada no dispara).
  const p2 = await newPatient(3);
  const b = await AppointmentsService.create({ clinicId: CENTRO, patientId: p2.id, doctorId: DOCTOR, boxId: BOX, ...(await evening(5, "21:30")) });
  await AppointmentsService.update(b.id, CENTRO, { status: "CONFIRMED" });
  await AppointmentAutomationService.sweep({ clinicId: CENTRO, now: inWindow });
  assert.equal(await prisma.automationRun.count({ where: { automationId: r.id, appointmentId: b.id } }), 0);
});

test("cancelada: avisa al equipo; apagada no actúa; la cita borrada deja el registro", async () => {
  const on = await rule({ name: "Aviso cancelación", trigger: "cancelled", action: "alert", config: { roles: ["SECRETARY"] } });
  const off = await rule({ name: "Apagada", trigger: "cancelled", action: "task", config: {} });
  await AppointmentAutomationService.update(CENTRO, off.id, { enabled: false }, ACTOR);
  const p = await newPatient(4);
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, boxId: BOX, ...(await evening(8, "20:00")) });
  await AppointmentsService.update(a.id, CENTRO, { status: "CANCELLED" });
  const alert = await prisma.internalAlert.findFirst({ where: { clinicId: CENTRO, referenceId: a.id, title: { contains: "Aviso cancelación" } } });
  assert.ok(alert, "se creó el aviso interno");
  assert.doesNotMatch(alert!.message, /diagn|ficha/i);
  assert.equal(await prisma.automationRun.count({ where: { automationId: off.id } }), 0);

  await prisma.internalAlert.deleteMany({ where: { referenceId: a.id } });
  await prisma.appointment.delete({ where: { id: a.id } });
  const runs = await AppointmentAutomationService.runs(CENTRO, on.id);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].appointment, null);
});

test("HTTP: las automatizaciones requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/automations`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `status ${res.status}`);
  const cron = await fetch(`${BASE_URL}/api/cron/appointment-automations`).catch(() => null);
  if (cron) assert.ok([401, 403].includes(cron.status), `cron ${cron.status}`);
});

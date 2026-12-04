// Fase 0.2: autenticación de crons, hora de Chile, ventana de recordatorios, candado y registro de ejecuciones.
// Las pruebas de base corren contra la base de desarrollo (seed de MediGest Centro) y limpian lo que crean.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { isCronAuthorized } from "../src/server/cron/cronAuth";
import { addDaysToDateString, chileDateString, chileLocalToDate, formatChile } from "../src/lib/chileTime";
import { reminderRange, sendAppointmentReminders } from "../src/server/notifications/AppointmentReminders";
import { acquireJobLock, releaseJobLock, runJob, safeErrorMessage } from "../src/server/cron/JobRunner";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { prisma } from "../src/lib/prisma";

const SECRET = "secreto-de-prueba-cron";
const h = (init: Record<string, string>) => new Headers(init);

// ---------- Unitarias ----------

test("cron: acepta Authorization Bearer (Vercel) y x-cron-secret", () => {
  assert.equal(isCronAuthorized(h({ authorization: `Bearer ${SECRET}` }), SECRET), true);
  assert.equal(isCronAuthorized(h({ authorization: `bearer ${SECRET}` }), SECRET), true);
  assert.equal(isCronAuthorized(h({ "x-cron-secret": SECRET }), SECRET), true);
});

test("cron: rechaza clave incorrecta, vacía o sin CRON_SECRET definido", () => {
  assert.equal(isCronAuthorized(h({ authorization: "Bearer otra" }), SECRET), false);
  assert.equal(isCronAuthorized(h({ "x-cron-secret": "otra" }), SECRET), false);
  assert.equal(isCronAuthorized(h({ authorization: SECRET }), SECRET), false, "sin el prefijo Bearer");
  assert.equal(isCronAuthorized(h({}), SECRET), false);
  assert.equal(isCronAuthorized(h({ authorization: "Bearer " }), ""), false);
  assert.equal(isCronAuthorized(h({ "x-cron-secret": "" }), undefined), false);
});

test("formatChile: usa la hora de Chile antes y después del cambio de horario de septiembre", () => {
  // 5-sep-2026: horario de invierno (UTC-4). 7-sep-2026: horario de verano (UTC-3).
  assert.equal(formatChile(new Date("2026-09-05T15:00:00Z"), "time"), "11:00");
  assert.equal(formatChile(new Date("2026-09-07T15:00:00Z"), "time"), "12:00");
  assert.equal(formatChile(new Date("2026-09-07T15:00:00Z"), "date"), "07-09-2026");
  // Abril: vuelve a UTC-4.
  assert.equal(formatChile(new Date("2026-04-03T15:00:00Z"), "time"), "12:00");
  assert.equal(formatChile(new Date("2026-04-06T15:00:00Z"), "time"), "11:00");
  // Una hora UTC de madrugada sigue siendo el día anterior en Chile.
  assert.equal(formatChile(new Date("2026-12-05T02:30:00Z"), "date"), "04-12-2026");
  assert.match(formatChile(new Date("2026-12-04T13:00:00Z")), /10:00/);
});

test("reminderRange: cubre exactamente el día siguiente en Chile, también en los cambios de horario", () => {
  const starts = ["2026-04-03", "2026-04-04", "2026-04-05", "2026-09-04", "2026-09-05", "2026-09-06", "2026-12-04"];
  for (const today of starts) {
    // 00:30 del 6 de septiembre no existe (el reloj salta a la 01:00): se usan horas que sí existen.
    for (const time of ["02:30", "09:00", "23:30"]) {
      const now = chileLocalToDate(today, time);
      const { day, from, to } = reminderRange(now);
      assert.equal(day, addDaysToDateString(today, 1));
      assert.equal(chileDateString(from), day, `${today} ${time}: inicio dentro del día`);
      assert.equal(chileDateString(new Date(to.getTime() - 1)), day, `${today} ${time}: fin dentro del día`);
      assert.notEqual(chileDateString(new Date(from.getTime() - 1)), day, "nada del día anterior");
      assert.notEqual(chileDateString(to), day, "nada del día siguiente");
      const hours = (to.getTime() - from.getTime()) / 3_600_000;
      assert.ok([23, 24, 25].includes(hours), `${day} dura ${hours} h`);
    }
  }
});

test("safeErrorMessage: no deja correos ni teléfonos en el registro", () => {
  const msg = safeErrorMessage(new Error("Fallo al enviar a ana.perez@correo.cl (+56 9 1234 5678)"));
  assert.doesNotMatch(msg, /ana\.perez|1234/);
  assert.match(msg, /\[correo\]/);
});

// ---------- Contra la base ----------

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const PACIENTE = "seed_cm_pat_ctro_18";
const BOX = "seed_cm_box_ctro_1";
const created = { appts: [] as string[], runs: [] as string[], locks: [] as string[] };

after(async () => {
  await prisma.appointment.deleteMany({ where: { id: { in: created.appts } } });
  await prisma.jobRun.deleteMany({ where: { id: { in: created.runs } } });
  await prisma.jobLock.deleteMany({ where: { name: { in: created.locks } } });
  await prisma.$disconnect();
});

test("candado: una segunda ejecución del mismo proceso a la vez queda omitida", async () => {
  const name = `test-lock-${Date.now()}`;
  created.locks.push(name);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const first = runJob(name, async () => {
    await gate;
    return { processed: 3 };
  });
  // Espera a que la primera tome el candado.
  for (let i = 0; i < 50; i++) {
    const lock = await prisma.jobLock.findUnique({ where: { name } });
    if (lock && lock.lockedUntil > new Date()) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const second = await runJob(name, async () => ({ processed: 99 }));
  release();
  const firstResult = await first;
  created.runs.push(firstResult.runId, second.runId);

  assert.equal(second.status, "SKIPPED");
  assert.equal(firstResult.status, "OK");
  const runs = await prisma.jobRun.findMany({ where: { name }, orderBy: { startedAt: "asc" } });
  assert.equal(runs.length, 2);
  assert.deepEqual(runs.map((r) => r.status).sort(), ["OK", "SKIPPED"]);
  assert.equal(runs.find((r) => r.status === "OK")?.processed, 3);
  assert.ok(runs.every((r) => r.finishedAt), "ambas quedan cerradas");
  // Liberado: la siguiente corre.
  const third = await runJob(name, async () => ({ processed: 1 }));
  created.runs.push(third.runId);
  assert.equal(third.status, "OK");
});

test("candado vencido: lo toma la siguiente ejecución", async () => {
  const name = `test-expired-${Date.now()}`;
  created.locks.push(name);
  assert.equal(await acquireJobLock(name, "a", 1), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await acquireJobLock(name, "b", 60_000), true, "venció el de a");
  assert.equal(await acquireJobLock(name, "c", 60_000), false, "b todavía lo tiene");
  await releaseJobLock(name, "b");
  assert.equal(await acquireJobLock(name, "c", 60_000), true);
});

test("un proceso que falla queda FAILED con el error sin datos personales", async () => {
  const name = `test-fail-${Date.now()}`;
  created.locks.push(name);
  const run = await runJob(name, async () => {
    throw new Error("No se pudo con paciente@correo.cl");
  });
  created.runs.push(run.runId);
  assert.equal(run.status, "FAILED");
  const row = await prisma.jobRun.findUniqueOrThrow({ where: { id: run.runId } });
  assert.equal(row.status, "FAILED");
  assert.doesNotMatch(row.error ?? "", /paciente@/);
});

async function tomorrowAppointment(time: string) {
  const day = reminderRange(new Date()).day;
  const startAt = chileLocalToDate(day, time);
  const appt = await prisma.appointment.create({
    data: {
      clinicId: CENTRO,
      patientId: PACIENTE,
      doctorId: DOCTOR,
      boxId: BOX,
      startAt,
      endAt: new Date(startAt.getTime() + 30 * 60_000),
      notes: "Prueba cron recordatorio",
    },
  });
  created.appts.push(appt.id);
  return appt;
}

test("recordatorios: llamar dos veces al cron envía un solo correo por cita", async () => {
  const appt = await tomorrowAppointment("23:00");
  const sent: { to: string; subject: string; html?: string }[] = [];
  const send = async (m: { to: string; subject: string; html?: string }) => {
    sent.push(m);
    return { ok: true as const };
  };
  const first = await sendAppointmentReminders({ origin: "http://localhost", send, clinicId: CENTRO, appointmentIds: [appt.id] });
  const second = await sendAppointmentReminders({ origin: "http://localhost", send, clinicId: CENTRO, appointmentIds: [appt.id] });
  assert.equal(first.processed, 1);
  assert.equal(second.processed, 0);
  assert.equal(sent.length, 1);
  // La hora del correo es la de Chile (23:00), no la UTC.
  assert.match(sent[0].html ?? sent[0].subject, /23:00/);
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } });
  assert.ok(row.reminderSentAt);
});

test("recordatorios: si el envío falla, la cita queda libre para reintentar", async () => {
  const appt = await tomorrowAppointment("22:00");
  const failing = async () => ({ ok: false as const, error: "Servidor caído" });
  const result = await sendAppointmentReminders({ origin: "http://localhost", send: failing, clinicId: CENTRO, appointmentIds: [appt.id] });
  assert.equal(result.failed, 1);
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } });
  assert.equal(row.reminderSentAt, null);
});

test("recordatorios: mover la cita de hora vuelve a habilitar el recordatorio", async () => {
  const appt = await tomorrowAppointment("21:00");
  await prisma.appointment.update({ where: { id: appt.id }, data: { reminderSentAt: new Date() } });
  // Cambiar solo las notas no lo limpia.
  await AppointmentsService.update(appt.id, CENTRO, { notes: "Prueba cron recordatorio (nota)" });
  assert.ok((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).reminderSentAt);
  const day = reminderRange(new Date()).day;
  const startAt = chileLocalToDate(day, "20:30");
  await AppointmentsService.update(appt.id, CENTRO, { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000) });
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).reminderSentAt, null);
});

test("recordatorios: las citas canceladas y las de pasado mañana no reciben recordatorio", async () => {
  const cancelled = await tomorrowAppointment("19:00");
  await prisma.appointment.update({ where: { id: cancelled.id }, data: { status: "CANCELLED" } });
  const later = await prisma.appointment.create({
    data: {
      clinicId: CENTRO,
      patientId: PACIENTE,
      doctorId: DOCTOR,
      boxId: BOX,
      startAt: chileLocalToDate(addDaysToDateString(reminderRange(new Date()).day, 1), "10:00"),
      endAt: chileLocalToDate(addDaysToDateString(reminderRange(new Date()).day, 1), "10:30"),
      notes: "Prueba cron recordatorio",
    },
  });
  created.appts.push(later.id);
  let calls = 0;
  const send = async () => {
    calls++;
    return { ok: true as const };
  };
  await sendAppointmentReminders({ origin: "http://localhost", send, clinicId: CENTRO, appointmentIds: [cancelled.id, later.id] });
  assert.equal(calls, 0);
});

test("rutas /api/cron/*: sin la clave responden 401 y no registran ejecución", async () => {
  process.env.CRON_SECRET = SECRET;
  const before = await prisma.jobRun.count();
  const routes = [
    await import("../src/app/api/cron/appointment-reminders/route"),
    await import("../src/app/api/cron/satisfaction-surveys/route"),
    await import("../src/app/api/cron/crm-flows/route"),
    await import("../src/app/api/cron/crm-scheduled/route"),
  ];
  for (const route of routes) {
    const res = await route.GET(new Request("http://localhost/api/cron/x", { headers: { authorization: "Bearer otra" } }));
    assert.equal(res.status, 401);
    const legacy = await route.GET(new Request("http://localhost/api/cron/x", { headers: { "x-cron-secret": "otra" } }));
    assert.equal(legacy.status, 401);
  }
  assert.equal(await prisma.jobRun.count(), before);
});

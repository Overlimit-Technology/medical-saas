// PA15: autogestión de citas (confirmar, cancelar y cambiar de hora) con los plazos de la sede.
// Corre contra la base de desarrollo en MediGest Centro con un paciente del seed; borra lo que crea.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "../src/lib/chileTime";
import { SelfService, SelfServiceError, allowedActions, deadlineMessage } from "../src/server/appointments/SelfService";
import { createActionToken, dayActionLink } from "../src/server/appointments/actionLink";
import { closeBusForTests, subscribe } from "../src/server/realtime/bus";
import { PortalLinkService } from "../src/server/portal/PortalLinkService";
import { visibleState } from "../src/presentation/agenda/nueva/types";

const CENTRO = "seed_cm_clinic_centro";
const PACIENTE = "seed_cm_pat_ctro_18";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const scope = { clinicId: CENTRO, patientId: PACIENTE };
const created: string[] = [];
const startedAt = new Date();

async function appt(day: string, time: string, extra: { doctorId?: string; patientId?: string; minutes?: number } = {}) {
  const startAt = chileLocalToDate(day, time);
  const row = await prisma.appointment.create({
    data: {
      clinicId: CENTRO,
      patientId: extra.patientId ?? PACIENTE,
      doctorId: extra.doctorId ?? DOCTOR,
      boxId: BOX,
      startAt,
      endAt: new Date(startAt.getTime() + (extra.minutes ?? 30) * 60_000),
      notes: "Prueba PA15",
    },
  });
  created.push(row.id);
  return row;
}

const isErr = (status: number) => (e: unknown) => e instanceof SelfServiceError && e.status === status;

after(async () => {
  await prisma.internalAlert.deleteMany({ where: { clinicId: CENTRO, referenceId: { in: created } } }).catch(() => undefined);
  await prisma.appointment.deleteMany({ where: { id: { in: created } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

// ---------- Unitarias ----------

test("plazos: confirmar hasta que empieza; cancelar y cambiar según las horas de la sede", () => {
  const rules = { cancelHours: 4, rescheduleHours: 24, otherProfessional: false };
  const now = new Date("2026-12-10T12:00:00Z");
  const at = (h: number, status = "SCHEDULED") => ({ status, startAt: new Date(now.getTime() + h * 3_600_000) });
  assert.deepEqual(allowedActions(at(48), rules, now), { confirm: true, cancel: true, reschedule: true });
  assert.deepEqual(allowedActions(at(10), rules, now), { confirm: true, cancel: true, reschedule: false });
  assert.deepEqual(allowedActions(at(3), rules, now), { confirm: true, cancel: false, reschedule: false });
  assert.deepEqual(allowedActions(at(-0.1), rules, now), { confirm: false, cancel: false, reschedule: false });
  assert.deepEqual(allowedActions(at(48, "CANCELLED"), rules, now), { confirm: false, cancel: false, reschedule: false });
  assert.deepEqual(allowedActions(at(48, "COMPLETED"), rules, now), { confirm: false, cancel: false, reschedule: false });
  // Plazo 0 = hasta la hora de la cita.
  assert.equal(allowedActions(at(0.5), { cancelHours: 0, rescheduleHours: 0, otherProfessional: false }, now).cancel, true);
  assert.match(deadlineMessage("cancel", rules), /menos de 4 horas/);
  assert.match(deadlineMessage("reschedule", { ...rules, rescheduleHours: 1 }), /menos de 1 hora de/);
});

test("agenda: «Reagendó por correo» cuando el paciente cambió la hora", () => {
  const base = { status: "CONFIRMED", startAt: new Date(Date.now() + 86_400_000).toISOString(), endAt: new Date(Date.now() + 90_000_000).toISOString() };
  assert.equal(visibleState({ ...base, confirmedVia: "email", rescheduledVia: "email" } as never, new Date()).label, "Reagendó por correo");
  assert.equal(visibleState({ ...base, confirmedVia: "portal" } as never, new Date()).label, "Confirmó por el portal");
});

// ---------- Contra la base ----------

test("cambiar hora: hora libre se guarda; la vieja queda libre, se avisa a recepción y en tiempo real", async () => {
  const day = addDaysToDateString(chileDateString(new Date()), 4);
  const a = await appt(day, "07:00");
  const before = await SelfService.slots(scope, a.id, {});
  assert.ok(before.slots.length > 0, "hay horas libres");
  assert.ok(before.slots.every((s) => s.doctorId === DOCTOR), "solo el mismo profesional (la sede no permite cambiar)");
  const target = before.slots.find((s) => s.date >= addDaysToDateString(day, 1)) ?? before.slots[0];

  const events: string[] = [];
  const off = subscribe(CENTRO, (e) => e.type === "appointments" && e.id && events.push(e.id));
  await new Promise((r) => setTimeout(r, 800)); // que la escucha quede lista

  const r = await SelfService.reschedule(scope, a.id, { newStartAt: target.startAt }, "email", { origin: "http://localhost" });
  assert.equal(r.startAt, target.startAt);
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } });
  assert.equal(row.startAt.toISOString(), target.startAt);
  assert.equal(row.endAt.getTime() - row.startAt.getTime(), 30 * 60_000, "mantiene el largo de la cita");
  assert.equal(row.status, "CONFIRMED");
  assert.equal(row.rescheduledVia, "email");
  assert.equal(row.reminderSentAt, null, "el recordatorio se vuelve a enviar para la hora nueva");

  const audit = await prisma.auditLog.findFirst({ where: { clinicId: CENTRO, entityId: a.id, action: "appointment_rescheduled_by_patient" } });
  assert.ok(audit);
  assert.match(audit.summary ?? "", /Reagendada por el paciente/);
  const alert = await prisma.internalAlert.findFirst({ where: { clinicId: CENTRO, referenceId: a.id, eventType: "APPOINTMENT_RESCHEDULED" } });
  assert.ok(alert, "alerta interna a recepción");

  for (let i = 0; i < 30 && !events.includes(a.id); i++) await new Promise((r) => setTimeout(r, 100));
  off();
  assert.ok(events.includes(a.id), "evento de tiempo real para la agenda");
});

test("cambiar hora: ocupada 409, fuera de plazo 400, otro profesional 400 y choque del paciente 409", async () => {
  const day = addDaysToDateString(chileDateString(new Date()), 5);
  const a = await appt(day, "07:15");
  const { slots } = await SelfService.slots(scope, a.id, {});
  const [first, second] = slots;
  assert.ok(first && second);

  // Otro paciente toma la hora con el mismo profesional mientras se elegía.
  const other = await prisma.patient.findFirstOrThrow({ where: { clinicId: CENTRO, id: { not: PACIENTE }, isActive: true }, select: { id: true } });
  const blocker = await appt(first.date, first.time, { patientId: other.id });
  await assert.rejects(SelfService.reschedule(scope, a.id, { newStartAt: first.startAt }, "link"), isErr(409));
  await prisma.appointment.delete({ where: { id: blocker.id } });

  // El propio paciente ya tiene otra cita a esa hora (con otro profesional).
  const ortho = await prisma.user.findFirst({ where: { id: { not: DOCTOR }, role: "DOCTOR", clinicMemberships: { some: { clinicId: CENTRO, status: "ACTIVE" } } }, select: { id: true } });
  if (ortho) {
    const mine = await appt(second.date, second.time, { doctorId: ortho.id });
    await assert.rejects(SelfService.reschedule(scope, a.id, { newStartAt: second.startAt }, "link"), isErr(409));
    await prisma.appointment.delete({ where: { id: mine.id } });
    // La sede no permite cambiar de profesional.
    await assert.rejects(SelfService.reschedule(scope, a.id, { newStartAt: second.startAt, doctorId: ortho.id }, "link"), isErr(400));
  }

  // Fuera de plazo (plazo por defecto: 2 horas): 400 y la cita no cambia.
  const late = new Date(a.startAt.getTime() - 60 * 60_000);
  await assert.rejects(SelfService.reschedule(scope, a.id, { newStartAt: second.startAt }, "link", {}, late), isErr(400));
  await assert.rejects(SelfService.cancel(scope, a.id, "link", {}, late), isErr(400));
  // Confirmar sí se puede hasta la hora.
  const c = await SelfService.confirm(scope, a.id, "link", {}, late);
  assert.equal(c.status, "CONFIRMED");
  // Ya empezada: 409.
  await assert.rejects(SelfService.cancel(scope, a.id, "link", {}, new Date(a.startAt.getTime() + 60_000)), isErr(409));

  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } });
  assert.equal(row.startAt.getTime(), a.startAt.getTime());
  // Cita de otro paciente: 404.
  await assert.rejects(SelfService.cancel({ clinicId: CENTRO, patientId: other.id }, a.id, "link"), isErr(404));
});

test("HTTP: horas y cambio desde el enlace del recordatorio; cambio desde el enlace personal", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`).then(() => true).catch(() => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  const day = addDaysToDateString(chileDateString(new Date()), 6);
  const a = await appt(day, "07:30");
  const token = createActionToken({ c: CENTRO, p: PACIENTE, d: day, exp: Math.floor(a.startAt.getTime() / 1000) });

  const horas = await fetch(`${BASE_URL}/api/public/cita/${token}/horas?appointmentId=${a.id}`);
  assert.equal(horas.status, 200);
  const { slots } = (await horas.json()) as { slots: Array<{ startAt: string }> };
  assert.ok(slots.length > 0);
  assert.equal((await fetch(`${BASE_URL}/api/public/cita/${token}x/horas?appointmentId=${a.id}`)).status, 404);

  const post = (body: unknown) => fetch(`${BASE_URL}/api/public/cita/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await post({ appointmentId: a.id, action: "reschedule", newStartAt: "mañana" })).status, 400);
  const ok = await post({ appointmentId: a.id, action: "reschedule", newStartAt: slots[0].startAt });
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).startAt.toISOString(), slots[0].startAt);

  // Enlace personal (/enlace): crea uno para el paciente y mueve otra cita.
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin.sede.test@medigest.test" }, select: { id: true } });
  const b = await appt(addDaysToDateString(day, 1), "07:30");
  const access = await PortalLinkService.createAccess({ clinicId: CENTRO, patientId: PACIENTE, userId: admin.id });
  t.after(() => prisma.patientPortalAccess.deleteMany({ where: { patientId: PACIENTE, createdAt: { gte: startedAt } } }).then(() => undefined));
  const h2 = await fetch(`${BASE_URL}/api/enlace/${access.token}/citas/${b.id}/horas`);
  assert.equal(h2.status, 200);
  const s2 = ((await h2.json()) as { slots: Array<{ startAt: string }> }).slots;
  const move = await fetch(`${BASE_URL}/api/enlace/${access.token}/citas/${b.id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reagendar", newStartAt: s2[s2.length - 1].startAt }),
  });
  assert.equal(move.status, 200, await move.clone().text());
  const rowB = await prisma.appointment.findUniqueOrThrow({ where: { id: b.id } });
  assert.equal(rowB.rescheduledVia, "link");

  // El enlace del correo de confirmación abre la página de ese día.
  const link = dayActionLink({ clinicId: CENTRO, patientId: PACIENTE, startAt: rowB.startAt });
  const page = await fetch(link.replace(/^https?:\/\/[^/]+/, BASE_URL));
  assert.equal(page.status, 200);
});

// Sesión 9: vacaciones con modelo propio (traspaso desde InternalAlert) y bloqueo de agenda (B-11).
// Corre contra la base local con `npm run seed:test` (no necesita el servidor). Limpia lo que crea.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { VacationsService } from "../src/server/vacations/VacationsService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { BookingService } from "../src/server/booking/BookingService";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const PACIENTE = "seed_cm_pat_ctro_18";
// Otro paciente: el mismo no puede tener dos citas a la vez y ese choque se informa antes que el del profesional.
const PACIENTE_2 = "seed_cm_pat_ctro_19";
const BOX = "seed_cm_box_ctro_1";

const created = { requests: [] as string[], alerts: [] as string[], appts: [] as string[] };
after(async () => {
  await prisma.appointment.deleteMany({ where: { id: { in: created.appts } } });
  await prisma.vacationRequest.deleteMany({ where: { OR: [{ id: { in: created.requests } }, { legacyAlertId: { in: created.alerts } }] } });
  await prisma.internalAlert.deleteMany({ where: { id: { in: created.alerts } } });
});

/** Próximo día hábil (lunes a sábado) desde hoy + n. */
function workday(n: number) {
  let d = addDaysToDateString(chileDateString(new Date()), n);
  while (weekdayOf(d) === 0) d = addDaysToDateString(d, 1);
  return d;
}

test("traspaso: una solicitud antigua (JSON en InternalAlert) pasa a VacationRequest una sola vez", async () => {
  const alert = await prisma.internalAlert.create({
    data: {
      id: `zz_vac_${Date.now()}`,
      clinicId: CENTRO,
      createdById: DOCTOR,
      title: "Solicitud de vacaciones",
      referenceType: "VACATION",
      message: JSON.stringify({ startDate: "2026-01-05", endDate: "2026-01-09", note: "Prueba", status: "approved" }),
    },
  });
  created.alerts.push(alert.id);
  await prisma.$executeRawUnsafe("SELECT zensya_backfill_vacations()");
  await prisma.$executeRawUnsafe("SELECT zensya_backfill_vacations()");
  const rows = await prisma.vacationRequest.findMany({ where: { legacyAlertId: alert.id } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "APPROVED");
  assert.equal(rows[0].startDate, "2026-01-05");
  assert.equal(rows[0].userId, DOCTOR);
  assert.ok(await prisma.internalAlert.findUnique({ where: { id: alert.id } }), "la alerta original no se borra");
});

test("una vacación aprobada bloquea agendar y mover citas del profesional ese día", async () => {
  const day = workday(40);
  const req = await VacationsService.create({ clinicId: CENTRO, userId: DOCTOR, startDate: day, endDate: day, note: "" });
  created.requests.push(req.id);
  const input = {
    clinicId: CENTRO,
    patientId: PACIENTE,
    doctorId: DOCTOR,
    boxId: BOX,
    startAt: chileLocalToDate(day, "21:00"),
    endAt: chileLocalToDate(day, "21:30"),
    createdBy: DOCTOR,
  };
  // Pendiente: todavía no bloquea.
  const ok = await AppointmentsService.create(input as never);
  created.appts.push(ok.id);
  await VacationsService.updateStatus({ clinicId: CENTRO, requestId: req.id, status: "approved", reviewerId: "seed_env_admin_sede" });

  await assert.rejects(
    () => AppointmentsService.create({ ...input, startAt: chileLocalToDate(day, "22:00"), endAt: chileLocalToDate(day, "22:30") } as never),
    /vacaciones/,
  );
  // Mover otra cita a ese día tampoco.
  const other = workday(41);
  const moved = await AppointmentsService.create({ ...input, startAt: chileLocalToDate(other, "21:00"), endAt: chileLocalToDate(other, "21:30") } as never);
  created.appts.push(moved.id);
  await assert.rejects(() => AppointmentsService.update(moved.id, CENTRO, { startAt: chileLocalToDate(day, "22:00"), endAt: chileLocalToDate(day, "22:30") }), /vacaciones/);
  // Cambiar el estado de una cita ya existente ese día sí se puede (no se mueve).
  await assert.doesNotReject(() => AppointmentsService.update(ok.id, CENTRO, { status: "CONFIRMED" }));
});

test("la reserva online no ofrece horas del profesional en vacaciones", async () => {
  const day = workday(10);
  const next = workday(11) === day ? workday(12) : workday(11);
  const req = await VacationsService.create({ clinicId: CENTRO, userId: DOCTOR, startDate: day, endDate: day, note: "" });
  created.requests.push(req.id);
  await VacationsService.updateStatus({ clinicId: CENTRO, requestId: req.id, status: "approved", reviewerId: "seed_env_admin_sede" });
  const clinic = { clinicId: CENTRO, name: "Centro", address: null, phone: null, openingTime: "08:00", closingTime: "20:00", slotMinutes: 30 };
  const slots = await BookingService.computeSlots(prisma as never, clinic, { doctorId: DOCTOR, fromDate: day, days: 2 });
  assert.equal(slots.some((s) => s.date === day), false, "ningún horario el día de vacaciones");
  assert.equal(slots.some((s) => s.date === next), true, "el día siguiente sí tiene horarios");
});

test("las vacaciones rechazadas no bloquean ni cuentan como días usados", async () => {
  const day = workday(60);
  const req = await VacationsService.create({ clinicId: CENTRO, userId: DOCTOR, startDate: day, endDate: day, note: "" });
  created.requests.push(req.id);
  await VacationsService.updateStatus({ clinicId: CENTRO, requestId: req.id, status: "rejected", reviewerId: "seed_env_admin_sede" });
  await assert.doesNotReject(() => VacationsService.assertNotOnVacation(CENTRO, DOCTOR, chileLocalToDate(day, "10:00")));
  const own = await VacationsService.listOwn(CENTRO, DOCTOR);
  assert.equal(own.find((v) => v.id === req.id)?.status, "rejected");
});

test("QA sesión 10: un choque de horario dice con quién choca y a qué hora", async () => {
  const day = workday(45);
  const input = {
    clinicId: CENTRO,
    patientId: PACIENTE,
    doctorId: DOCTOR,
    boxId: BOX,
    startAt: chileLocalToDate(day, "21:00"),
    endAt: chileLocalToDate(day, "21:30"),
    createdBy: DOCTOR,
  };
  const first = await AppointmentsService.create(input as never);
  created.appts.push(first.id);
  await assert.rejects(
    () => AppointmentsService.create({ ...input, patientId: PACIENTE_2, startAt: chileLocalToDate(day, "21:15"), endAt: chileLocalToDate(day, "21:45") } as never),
    /Conflicto de agenda: .+ ya tiene una cita de 21:00 a 21:30\./,
  );
});

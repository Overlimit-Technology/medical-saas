// PA01 · Feriados y cierres de la sede: reglas, disponibilidad, bloqueo al agendar, citas por mover y la API pública.
// Corre contra la base de desarrollo (no necesita el servidor salvo la prueba HTTP). Limpia lo que crea.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { HolidayService, mergeClosedDays } from "../src/server/holidays/HolidayService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { BookingService } from "../src/server/booking/BookingService";
import { closeBusForTests } from "../src/server/realtime/bus";
import { normalizeHolidays } from "../scripts/sync-holidays";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const PACIENTE = "seed_cm_pat_ctro_18";
const BOX = "seed_cm_box_ctro_1";
const ACTOR = "seed_env_admin_sede";

const created = { holidays: [] as string[], days: [] as string[], appts: [] as string[] };
let restoreBooking: { bookingKey: string | null; bookingEnabled: boolean } | null = null;
after(async () => {
  if (restoreBooking) await prisma.clinicSettings.update({ where: { clinicId: CENTRO }, data: restoreBooking });
  await prisma.appointment.deleteMany({ where: { id: { in: created.appts } } });
  await prisma.holiday.deleteMany({ where: { id: { in: created.holidays } } });
  await prisma.clinicClosure.deleteMany({ where: { clinicId: CENTRO, date: { in: created.days } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

/** Día hábil libre (lunes a sábado, sin feriado ni cierre) desde hoy + n. */
async function freeWorkday(n: number) {
  let d = addDaysToDateString(chileDateString(new Date()), n);
  for (;;) {
    const taken = weekdayOf(d) === 0 || created.days.includes(d) || (await HolidayService.closedDays(CENTRO, d, d)).has(d);
    if (!taken) return d;
    d = addDaysToDateString(d, 1);
  }
}

// ---------- Unitarias ----------

test("días cerrados: nacional, regional según la región, excepción de la sede y cierre propio", () => {
  const holidays = [
    { date: "2027-06-07", name: "Asalto y Toma del Morro de Arica", regionCode: "CL-AP" },
    { date: "2027-09-18", name: "Independencia Nacional", regionCode: "" },
    { date: "2027-09-19", name: "Glorias del Ejército", regionCode: "" },
  ];
  const closures = [
    { date: "2027-09-19", kind: "OPEN", name: null },
    { date: "2027-03-10", kind: "CLOSED", name: "Aniversario" },
    { date: "2027-03-11", kind: "CLOSED", name: null },
  ];
  const santiago = mergeClosedDays(holidays, closures, "CL-RM");
  assert.equal(santiago.has("2027-06-07"), false, "el regional de Arica no aplica en Santiago");
  assert.equal(santiago.get("2027-09-18")?.name, "Independencia Nacional");
  assert.equal(santiago.has("2027-09-19"), false, "la sede trabaja ese feriado");
  assert.deepEqual(santiago.get("2027-03-10"), { date: "2027-03-10", name: "Aniversario", kind: "closure" });
  assert.equal(santiago.get("2027-03-11")?.name, "Sede cerrada");
  assert.equal(mergeClosedDays(holidays, [], "CL-AP").has("2027-06-07"), true, "en Arica sí");
  assert.equal(mergeClosedDays(holidays, [], null).has("2027-06-07"), false, "sin región solo nacionales");
});

test("script de feriados: solo fechas del año, región ISO válida, sin duplicados", () => {
  const rows = normalizeHolidays(2027, [
    { date: "2027-01-01", name: " Año Nuevo " },
    { date: "2027-01-01", name: "Año Nuevo" },
    { date: "2026-12-25", name: "Navidad" },
    { date: "2027-06-07", name: "Morro de Arica", region: "cl-ap" },
    { date: "2027-08-20", name: "Malo", region: "Ñuble" },
    { date: "no-es-fecha", name: "x" },
    { date: "2027-05-01", name: "" },
  ]);
  assert.deepEqual(rows, [
    { date: "2027-01-01", name: "Año Nuevo", regionCode: "" },
    { date: "2027-06-07", name: "Morro de Arica", regionCode: "CL-AP" },
  ]);
});

// ---------- Contra la base ----------

test("un feriado no ofrece horas; si la sede lo trabaja, vuelven", async () => {
  const day = await freeWorkday(20);
  const clinic = await BookingService.clinicById(CENTRO);
  const before = await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: day, days: 1 });
  assert.ok(before.length > 0, "hay horas ese día antes del feriado");

  const h = await prisma.holiday.create({ data: { date: day, year: Number(day.slice(0, 4)), name: "Feriado de prueba PA01", source: "prueba" } });
  created.holidays.push(h.id);
  assert.equal((await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: day, days: 1 })).length, 0, "el feriado no se ofrece");

  created.days.push(day);
  await HolidayService.setDay(CENTRO, { date: day, kind: "OPEN" }, ACTOR);
  assert.ok((await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: day, days: 1 })).length > 0, "con la excepción vuelve a ofrecerse");
  await HolidayService.clearDay(CENTRO, day, ACTOR);
});

test("cierre propio: bloquea agendar y mover a ese día, y lista las citas que ya estaban", async () => {
  const day = await freeWorkday(26);
  const other = await freeWorkday(33);
  const input = { clinicId: CENTRO, patientId: PACIENTE, doctorId: DOCTOR, boxId: BOX, startAt: chileLocalToDate(day, "19:00"), endAt: chileLocalToDate(day, "19:30"), createdBy: DOCTOR };
  const existing = await AppointmentsService.create(input as never);
  created.appts.push(existing.id);

  created.days.push(day);
  const affected = await HolidayService.setDay(CENTRO, { date: day, kind: "CLOSED", name: "Inventario" }, ACTOR);
  assert.ok(affected.some((a) => a.id === existing.id), "la cita tomada aparece por mover");
  const conflicts = await HolidayService.upcomingConflicts(CENTRO, chileDateString(new Date()));
  assert.equal(conflicts.find((c) => c.id === existing.id)?.closedName, "Inventario");

  await assert.rejects(
    AppointmentsService.create({ ...input, startAt: chileLocalToDate(day, "19:30"), endAt: chileLocalToDate(day, "20:00") } as never),
    /Conflicto: la sede no atiende ese día \(Inventario\)/,
  );
  // La cita que ya estaba se puede confirmar (no cambia de día)…
  await AppointmentsService.update(existing.id, CENTRO, { status: "CONFIRMED" } as never);
  // …y moverla a un día abierto; volver a moverla al día cerrado no.
  const moved = await AppointmentsService.update(existing.id, CENTRO, { startAt: chileLocalToDate(other, "19:00"), endAt: chileLocalToDate(other, "19:30") } as never);
  assert.equal(chileDateString(new Date(moved.startAt)), other);
  await assert.rejects(
    AppointmentsService.update(existing.id, CENTRO, { startAt: chileLocalToDate(day, "19:00"), endAt: chileLocalToDate(day, "19:30") } as never),
    /Conflicto: la sede no atiende/,
  );
  const audit = await prisma.auditLog.findFirst({ where: { clinicId: CENTRO, action: "clinic_closure", summary: { contains: day } }, orderBy: { occurredAt: "desc" } });
  assert.ok(audit, "el cierre queda auditado");
});

test("HTTP: la API pública de horas no devuelve cupos en un cierre; feriados requiere sesión", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`).then(() => true).catch(() => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  assert.equal((await fetch(`${BASE_URL}/api/clinic-settings/holidays`)).status, 401);
  let settings = await prisma.clinicSettings.findUnique({ where: { clinicId: CENTRO }, select: { bookingKey: true, bookingEnabled: true } });
  if (!settings) return t.skip("Centro no tiene configuración");
  if (!settings.bookingKey || !settings.bookingEnabled) {
    // Se enciende solo durante la prueba y se deja como estaba.
    restoreBooking = { bookingKey: settings.bookingKey, bookingEnabled: settings.bookingEnabled };
    settings = await prisma.clinicSettings.update({ where: { clinicId: CENTRO }, data: { bookingEnabled: true, bookingKey: settings.bookingKey ?? `prueba-pa01-${Date.now()}` }, select: { bookingKey: true, bookingEnabled: true } });
  }
  const day = await freeWorkday(12);
  const url = `${BASE_URL}/api/public/booking/${settings.bookingKey}/slots?doctorId=${DOCTOR}&from=${day}&days=1`;
  const open = await fetch(url).then((r) => r.json());
  assert.ok(open.slots?.length > 0, `hay horas antes del cierre: ${JSON.stringify(open).slice(0, 200)}`);
  created.days.push(day);
  await HolidayService.setDay(CENTRO, { date: day, kind: "CLOSED", name: "Cierre de prueba" }, ACTOR);
  const closed = await fetch(url).then((r) => r.json());
  assert.equal(closed.slots.length, 0);
});

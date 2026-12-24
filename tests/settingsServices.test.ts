// Configuración con base de datos: lo que pasa al quitar, repetir o cambiar algo que ya se usó.
// Crea su propia clínica y la borra al terminar.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { normalizeId } from "../src/lib/normalize";
import { prisma } from "../src/lib/prisma";
import { uniqueFields } from "../src/lib/uniqueFields";
import { BoxesService } from "../src/server/boxes/BoxesService";
import { PagosService } from "../src/server/caja/PagosService";
import { isClinicClosed } from "../src/server/chat-meta/autoReplyDispatch";
import { DoctorsService } from "../src/server/doctors/DoctorsService";
import { FormTemplatesService } from "../src/server/form-templates/FormTemplatesService";
import { HolidayError, HolidayService } from "../src/server/holidays/HolidayService";
import { resolveEmailTemplate } from "../src/server/notifications/emailTemplates";
import { planUsage } from "../src/server/plans/EntitlementsService";
import { addAdjustment, getPayroll } from "../src/server/professional-payouts/PayrollService";
import { TeamService } from "../src/server/team/TeamService";
import { TreatmentsService } from "../src/server/treatments/TreatmentsService";

const tag = `zz${Date.now()}`;
const ids = { clinic: "", admin: "", doctor: "", front: "", patient: "", box: "" };

async function person(role: "ADMIN" | "DOCTOR" | "SECRETARY", name: string, rut: string) {
  const u = await prisma.user.create({
    data: {
      email: `${tag}-${name.toLowerCase()}@prueba.local`,
      role,
      passwordHash: "no-se-usa",
      clinicalPinHash: "tampoco",
      profile: { create: { firstName: name, lastName: "Prueba", phone: "+56911111111", ...(role === "DOCTOR" ? {} : { rut }) } },
      ...(role === "DOCTOR" ? { doctorProfile: { create: { rut, rutNormalized: normalizeId(rut) } } } : {}),
      clinicMemberships: { create: { clinicId: ids.clinic, status: "ACTIVE" } },
    },
  });
  return u.id;
}
const book = (day: string, from = "10:00", to = "10:30") =>
  prisma.appointment.create({ data: { clinicId: ids.clinic, patientId: ids.patient, doctorId: ids.doctor, boxId: ids.box, startAt: chileLocalToDate(day, from), endAt: chileLocalToDate(day, to) } });

before(async () => {
  ids.clinic = (await prisma.clinic.create({ data: { name: `${tag} Configuración`, city: "Prueba", billingStatus: "ACTIVE", regionCode: "CL-RM" } })).id;
  await prisma.clinicSubscription.create({ data: { clinicId: ids.clinic, planKey: "total" } });
  ids.admin = await person("ADMIN", "Ada", `${tag}1`);
  ids.doctor = await person("DOCTOR", "Dora", `${tag}2`);
  ids.front = await person("SECRETARY", "Rita", `${tag}3`);
  ids.patient = (await prisma.patient.create({ data: { clinicId: ids.clinic, firstName: "Pía", lastName: "Prueba", run: tag, runNormalized: tag } })).id;
  ids.box = (await BoxesService.create(ids.clinic, "Box 1")).id;
});

after(async () => {
  const clinicId = ids.clinic;
  if (clinicId) {
    await prisma.appointment.deleteMany({ where: { clinicId } });
    await prisma.patientTreatment.deleteMany({ where: { patient: { clinicId } } });
    await prisma.clinicalRecord.deleteMany({ where: { clinicId } });
    await prisma.formTemplate.deleteMany({ where: { clinicId } });
    await prisma.resource.deleteMany({ where: { clinicId } });
    await prisma.payoutAdjustment.deleteMany({ where: { clinicId } });
    await prisma.auditLog.deleteMany({ where: { clinicId } }).catch(() => undefined);
    await prisma.patient.deleteMany({ where: { clinicId } });
    await prisma.clinic.delete({ where: { id: clinicId } });
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
  }
  await prisma.$disconnect();
});

test("boxes: uno con citas se guarda aparte y vuelve con ellas; el nombre no se repite", async () => {
  const spare = await BoxesService.create(ids.clinic, "Box 2");
  assert.deepEqual(await BoxesService.remove(spare.id, ids.clinic), { softDeleted: false }, "sin citas se borra");

  const used = await BoxesService.create(ids.clinic, "Box 3");
  await prisma.appointment.create({ data: { clinicId: ids.clinic, patientId: ids.patient, doctorId: ids.doctor, boxId: used.id, startAt: chileLocalToDate("2026-03-02", "10:00"), endAt: chileLocalToDate("2026-03-02", "10:30") } });
  assert.deepEqual(await BoxesService.remove(used.id, ids.clinic), { softDeleted: true });
  assert.equal((await BoxesService.list(ids.clinic)).some((b) => b.id === used.id), false);
  assert.equal(await prisma.appointment.count({ where: { boxId: used.id } }), 1, "la cita antigua no se borra");

  await assert.rejects(() => BoxesService.update(ids.box, ids.clinic, "Box 3"), /era un box que quitaste/);
  assert.equal((await BoxesService.create(ids.clinic, " Box 3 ")).id, used.id, "al agregarlo de nuevo es el mismo");
  await assert.rejects(() => BoxesService.create(ids.clinic, "Box 3"), /Ya tienes un box con ese nombre/);
  await assert.rejects(() => BoxesService.update(ids.box, ids.clinic, "Box 3"), /Ya tienes un box con ese nombre/);
});

test("tratamientos: uno ya usado deja de ofrecerse y conserva su historial", async () => {
  const unused = await TreatmentsService.create(ids.clinic, { name: "Nunca usado", price: 1000 });
  assert.deepEqual(await TreatmentsService.remove(unused.id, ids.clinic), { retired: false });
  assert.equal(await prisma.treatment.count({ where: { id: unused.id } }), 0);

  const t = await TreatmentsService.create(ids.clinic, { name: "Limpieza", price: 20000 });
  await prisma.patientTreatment.create({ data: { patientId: ids.patient, treatmentId: t.id } });
  assert.deepEqual(await TreatmentsService.remove(t.id, ids.clinic), { retired: true });
  const offered = async () => (await Promise.all([TreatmentsService.list(ids.clinic), PagosService.listTreatments(ids.clinic)])).map((list) => list.some((x) => x.id === t.id));
  assert.deepEqual(await offered(), [false, false], "ni en Configuración ni en la caja");
  assert.equal((await prisma.patientTreatment.findFirst({ where: { patientId: ids.patient }, include: { treatment: true } }))?.treatment.name, "Limpieza");

  const other = await TreatmentsService.create(ids.clinic, { name: "Blanqueamiento", price: 90000 });
  await assert.rejects(() => TreatmentsService.update(other.id, ids.clinic, { name: "Limpieza", price: 1 }), /dejaste de ofrecer/);
  const back = await TreatmentsService.create(ids.clinic, { name: "Limpieza", price: 25000 });
  assert.deepEqual([back.id, back.price], [t.id, 25000], "vuelve el mismo, con el precio nuevo");
  assert.deepEqual(await offered(), [true, true]);
  await assert.rejects(() => TreatmentsService.create(ids.clinic, { name: "Limpieza", price: 1 }), /Ya existe un tratamiento con ese nombre/);
});

test("documentos: cambiar uno ya llenado archiva el anterior sin tocar lo que se llenó", async () => {
  const admin = { userId: ids.admin, role: "ADMIN" };
  const q = (label: string) => ({ label, fieldType: "TEXT" as const, position: 0, isRequired: false });
  const old = await FormTemplatesService.create(ids.clinic, admin, { name: "Informe", templateType: "REPORT", fields: [q("Motivo")] });
  await prisma.clinicalRecord.create({ data: { clinicId: ids.clinic, templateId: old.id, patientId: ids.patient, doctorId: ids.doctor } });
  const next = await FormTemplatesService.create(ids.clinic, admin, { name: "Informe", templateType: "REPORT", fields: [q("Motivo"), q("Examen")], replaces: old.id });

  assert.deepEqual((await FormTemplatesService.list(ids.clinic, admin, "REPORT")).map((x) => x.id), [next.id], "se ve uno solo");
  const kept = await FormTemplatesService.getById(old.id, ids.clinic);
  assert.deepEqual([kept.isActive, kept.fields.length, kept._count.clinicalRecords], [false, 1, 1]);
  await assert.rejects(() => FormTemplatesService.create(ids.clinic, admin, { name: "Otro", templateType: "REPORT", fields: [q("x")], replaces: old.id }), /ya no está/);

  const mine = { userId: ids.doctor, role: "DOCTOR" };
  await FormTemplatesService.create(ids.clinic, mine, { name: "Mi informe", templateType: "REPORT", fields: [q("x")] });
  await assert.rejects(() => FormTemplatesService.create(ids.clinic, mine, { name: "Mi informe", templateType: "REPORT", fields: [q("x")] }), /Ya existe un documento con ese nombre/);
  await assert.rejects(() => FormTemplatesService.update(next.id, ids.clinic, mine, { name: "Cambiado" }), /No puedes modificar/);
});

test("equipo: cambiar el nombre a alguien de recepción no le borra el teléfono", async () => {
  await DoctorsService.update(ids.front, ids.clinic, { firstName: "Rosa" }, ids.admin);
  const p = await prisma.userProfile.findUnique({ where: { userId: ids.front } });
  assert.deepEqual([p?.firstName, p?.lastName, p?.phone], ["Rosa", "Prueba", "+56911111111"]);
});

test("equipo: quien sale libera su cupo, sus citas quedan avisadas y puede volver", async () => {
  const me = { clinicId: ids.clinic, actorId: ids.admin };
  const entry = async (id: string) => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id }, select: { status: true, sessionVersion: true, clinicMemberships: { select: { clinicId: true, status: true } } } });
    return { status: u.status, version: u.sessionVersion, sede: u.clinicMemberships.find((m) => m.clinicId === ids.clinic)?.status };
  };
  const nadia = await person("DOCTOR", "Nadia", `${tag}5`);
  const day = addDaysToDateString(chileDateString(new Date()), 20);
  const appt = await prisma.appointment.create({ data: { clinicId: ids.clinic, patientId: ids.patient, doctorId: nadia, boxId: ids.box, startAt: chileLocalToDate(day, "15:00"), endAt: chileLocalToDate(day, "15:30") } });
  assert.equal((await planUsage(ids.clinic)).professionals, 2);
  assert.equal(await TeamService.upcoming(ids.clinic, nadia), 1);

  assert.deepEqual(await TeamService.remove(nadia, me), { softDeleted: true });
  assert.equal((await planUsage(ids.clinic)).professionals, 1, "deja libre su cupo del plan");
  assert.equal((await DoctorsService.list(ids.clinic)).some((d) => d.id === nadia), false);
  // Lo que se le debe del mes sigue en Liquidaciones, aunque ya no esté; otro mes, sin nada suyo, no aparece.
  const pay = { userId: ids.admin, clinicId: ids.clinic, role: "ADMIN", permissions: [] };
  const paid = async (month: string) => (await getPayroll(pay, month)).rows.map((r) => [r.name, r.former, r.liquidation.payableAmount]);
  await addAdjustment(pay, { doctorId: nadia, month: "2026-03", kind: "BONUS", mode: "AMOUNT", value: 10000, reason: "Turno extra" });
  const march = await paid("2026-03");
  assert.deepEqual(march.map((r) => r.slice(0, 2)).sort(), [["Dora Prueba", false], ["Nadia Prueba", true]]);
  assert.ok(Number(march.find((r) => r[0] === "Nadia Prueba")![2]) > 0);
  assert.deepEqual((await paid("2026-02")).map((r) => r[0]), ["Dora Prueba"]);
  assert.deepEqual(await TeamService.former(ids.clinic), [{ id: nadia, name: "Nadia Prueba", job: "Profesional", upcoming: 1, nextAppointmentId: appt.id }]);
  assert.equal(await TeamService.formerWith(ids.clinic, { email: `${tag}-NADIA@prueba.local`, rut: "1-9" }), "Nadia Prueba", "reconoce el correo");
  assert.equal(await TeamService.formerWith(ids.clinic, { email: "otra@prueba.local", rut: `${tag}5` }), "Nadia Prueba", "reconoce el RUT");
  await assert.rejects(() => TeamService.remove(nadia, me), /no encontrado/);

  const before = (await entry(nadia)).version;
  assert.deepEqual(await TeamService.restore(nadia, me), { name: "Nadia Prueba" });
  assert.deepEqual(await entry(nadia), { status: "ACTIVE", version: before + 1, sede: "ACTIVE" }, "las sesiones antiguas no reviven");
  assert.equal((await DoctorsService.list(ids.clinic)).some((d) => d.id === nadia), true);
  assert.deepEqual(await TeamService.former(ids.clinic), []);

  // Suspendida por Zensya, no por la clínica: ni se puede sacar ni devolverle el acceso desde aquí.
  await prisma.user.update({ where: { id: nadia }, data: { status: "SUSPENDED" } });
  assert.deepEqual(await TeamService.former(ids.clinic), []);
  await assert.rejects(() => TeamService.remove(nadia, me), /no encontrado/);
  await assert.rejects(() => TeamService.restore(nadia, me), /No encontramos/);
  await prisma.clinicMembership.updateMany({ where: { userId: nadia }, data: { status: "INACTIVE" } });
  await assert.rejects(() => TeamService.restore(nadia, me), /Zensya suspendió esta cuenta/);

  const log = await prisma.auditLog.findMany({ where: { clinicId: ids.clinic, module: "usuarios", entityId: nadia }, orderBy: { occurredAt: "asc" }, select: { action: true, actorId: true } });
  assert.deepEqual(log, [{ action: "user_removed", actorId: ids.admin }, { action: "user_restored", actorId: ids.admin }]);
  await prisma.appointment.delete({ where: { id: appt.id } });
});

test("equipo: volver a una sede no devuelve el acceso a la otra, y sin registros se borra del todo", async () => {
  const other = (await prisma.clinic.create({ data: { name: `${tag} Otra sede`, city: "Prueba", billingStatus: "ACTIVE" } })).id;
  try {
    const sedes = async (userId: string) => Object.fromEntries((await prisma.clinicMembership.findMany({ where: { userId } })).map((m) => [m.clinicId === other ? "otra" : "esta", m.status]));
    const olga = await person("DOCTOR", "Olga", `${tag}6`);
    await prisma.clinicMembership.create({ data: { userId: olga, clinicId: other, status: "ACTIVE" } });
    const appt = await prisma.appointment.create({ data: { clinicId: ids.clinic, patientId: ids.patient, doctorId: olga, boxId: ids.box, startAt: chileLocalToDate("2026-03-03", "10:00"), endAt: chileLocalToDate("2026-03-03", "10:30") } });

    await TeamService.remove(olga, { clinicId: ids.clinic, actorId: ids.admin });
    assert.deepEqual(await sedes(olga), { esta: "INACTIVE", otra: "ACTIVE" });
    assert.equal((await prisma.user.findUnique({ where: { id: olga } }))?.status, "ACTIVE", "en la otra sede sigue entrando");
    await TeamService.remove(olga, { clinicId: other, actorId: ids.admin });
    assert.equal((await prisma.user.findUnique({ where: { id: olga } }))?.status, "SUSPENDED");
    await TeamService.restore(olga, { clinicId: ids.clinic, actorId: ids.admin });
    assert.deepEqual(await sedes(olga), { esta: "ACTIVE", otra: "INACTIVE" });
    await prisma.appointment.delete({ where: { id: appt.id } });

    const inma = await person("SECRETARY", "Inma", `${tag}7`);
    assert.deepEqual(await TeamService.remove(inma, { clinicId: ids.clinic, actorId: ids.admin }), { softDeleted: false });
    assert.equal(await prisma.user.count({ where: { id: inma } }), 0);
  } finally {
    await prisma.auditLog.deleteMany({ where: { clinicId: other } });
    await prisma.clinic.delete({ where: { id: other } });
  }
});

test("un correo o un RUT repetido dice cuál es", async () => {
  const again = { email: `${tag}-rita@prueba.local`, role: "SECRETARY" as const, passwordHash: "x" };
  await assert.rejects(() => prisma.user.create({ data: again }), (e: unknown) => assert.deepEqual(uniqueFields(e), ["email"]) === undefined);
  await assert.rejects(() => prisma.doctorProfile.create({ data: { userId: ids.front, rut: "x", rutNormalized: normalizeId(`${tag}2`) } }), (e: unknown) => assert.deepEqual(uniqueFields(e), ["rutNormalized"]) === undefined);
});

test("la contraseña y el PIN cifrados no salen de la base si nadie los pide", async () => {
  const u = (await prisma.user.findUnique({ where: { id: ids.doctor }, include: { profile: true } })) as Record<string, unknown> | null;
  assert.equal(u?.email, `${tag}-dora@prueba.local`);
  assert.equal("passwordHash" in u!, false);
  assert.equal("clinicalPinHash" in u!, false);
  const m = await prisma.clinicMembership.findFirst({ where: { userId: ids.doctor }, include: { user: true } });
  assert.equal("clinicalPinHash" in m!.user, false, "tampoco por una relación");
});

test("días y horario: cada día con su hora, feriados, excepciones y respuestas de «está cerrado»", async () => {
  const day = { open: "09:00", close: "18:00" };
  const short = { open: "09:00", close: "13:00" };
  await HolidayService.setWeek(ids.clinic, [null, day, day, day, day, day, short], ids.admin);
  await assert.rejects(() => HolidayService.setWeek(ids.clinic, [null, null, null, null, null, null, null], ids.admin), HolidayError);
  await assert.rejects(() => HolidayService.setWeek(ids.clinic, [null, { open: "18:00", close: "09:00" }, day, day, day, day, null], ids.admin), HolidayError);

  // 2027-01-04 es lunes; el 9, sábado; el 10, domingo. El 1 es feriado (viernes).
  const cal = async () => HolidayService.calendar(ids.clinic, "2027-01-01", "2027-01-31");
  let c = await cal();
  assert.deepEqual([c.hoursOn("2027-01-04"), c.hoursOn("2027-01-09"), c.hoursOn("2027-01-10"), c.hoursOn("2027-01-01")], [day, short, null, null]);

  await HolidayService.setHolidaysClosed(ids.clinic, false, ids.admin);
  assert.deepEqual((await cal()).hoursOn("2027-01-01"), day, "si atiende los feriados, usa la hora de ese día");
  await HolidayService.setHolidaysClosed(ids.clinic, true, ids.admin);
  await HolidayService.setDay(ids.clinic, { date: "2027-01-10", kind: "OPEN" }, ids.admin);
  await HolidayService.setDay(ids.clinic, { date: "2027-01-01", kind: "OPEN" }, ids.admin);
  c = await cal();
  assert.deepEqual([c.hoursOn("2027-01-10"), c.hoursOn("2027-01-01")], [day, day], "un domingo o un feriado abierto usan el horario habitual");

  assert.equal(await isClinicClosed(ids.clinic, chileLocalToDate("2027-01-09", "12:59")), false);
  assert.equal(await isClinicClosed(ids.clinic, chileLocalToDate("2027-01-09", "13:00")), true, "sábado después de la 1");
  assert.equal(await isClinicClosed(ids.clinic, chileLocalToDate("2027-01-17", "11:00")), true, "domingo");
});

test("cerrar por vacaciones avisa qué citas quedaron, y reabrir lo deja como estaba", async () => {
  let day = addDaysToDateString(chileDateString(new Date()), 40);
  while (weekdayOf(day) !== 3 || (await HolidayService.closedDays(ids.clinic, day, day)).has(day)) day = addDaysToDateString(day, 1);
  const appt = await book(day);
  const moved = await HolidayService.closeRange(ids.clinic, { from: day, to: addDaysToDateString(day, 1), name: "Vacaciones" }, ids.admin);
  assert.deepEqual(moved.map((a) => a.id), [appt.id]);
  assert.deepEqual((await HolidayService.upcomingConflicts(ids.clinic, chileDateString(new Date()))).map((a) => [a.id, a.closedName]), [[appt.id, "Vacaciones"]]);
  await assert.rejects(() => HolidayService.assertOpen(ids.clinic, appt.startAt), /no atiende ese día \(Vacaciones\)/);
  await HolidayService.clearRange(ids.clinic, day, addDaysToDateString(day, 1), ids.admin);
  await HolidayService.assertOpen(ids.clinic, appt.startAt);
  assert.deepEqual(await HolidayService.upcomingConflicts(ids.clinic, chileDateString(new Date())), []);
});

test("correo a alguien nuevo del equipo: dice el nombre de la clínica, no un código", async () => {
  const mail = await resolveEmailTemplate(ids.clinic, "USER_WELCOME", { name: "Ada", email: "ada@prueba.local", password: "x", clinics: "Centro" });
  assert.match(mail.subject, new RegExp(`Bienvenido a ${tag}`));
  assert.doesNotMatch(`${mail.subject} ${mail.text}`, /[{}]/);
});

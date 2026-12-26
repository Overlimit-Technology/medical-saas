// PA11: recursos reservables (salas y equipos). Corre contra la base de desarrollo en MediGest Centro con
// pacientes, tratamiento y recursos de prueba propios, a las 21:00 de un día hábil (fuera del horario de la sede,
// donde no hay citas del seed); borra todo lo que crea. La prueba HTTP necesita el servidor (BASE_URL).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { TreatmentPlansService } from "../src/server/treatment-plans/TreatmentPlansService";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { groupRequirements, pickResources, ResourceService } from "../src/server/resources/ResourceService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCS = ["seed_cm_usr_doc_general", "seed_cm_usr_doc_ortho", "seed_cm_usr_doc_multi"];
const BOXES = ["seed_cm_box_ctro_1", "seed_cm_box_ctro_2", "seed_cm_box_ctro_3"];
const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const stamp = Date.now();
const patients: string[] = [];
const resources: string[] = [];
const treatments: string[] = [];

async function newPatient(n: number) {
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: { clinicId: CENTRO, firstName: `Recurso${n}`, lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KR${stamp}${n}`, email: `recurso${n}.${stamp}@medigest.test` },
  });
  patients.push(p.id);
  return p;
}

async function newResource(name: string, kind: "ROOM" | "EQUIPMENT") {
  const r = await ResourceService.create(CENTRO, { name: `${name} ${stamp}`, kind }, ACTOR);
  resources.push(r.id);
  return r;
}

/** 21:00–21:30 (la otra prueba usa también 22:00) de un día hábil abierto, n días adelante (sin citas del seed a esa hora). */
async function eveningSlot(n: number) {
  let day = addDaysToDateString(chileDateString(new Date()), n);
  while (weekdayOf(day) === 0 || (await HolidayService.closedDays(CENTRO, day, day)).has(day)) day = addDaysToDateString(day, 1);
  return { startAt: chileLocalToDate(day, "21:00"), endAt: chileLocalToDate(day, "21:30") };
}

after(async () => {
  const appts = await prisma.appointment.findMany({ where: { patientId: { in: patients } }, select: { id: true } });
  await prisma.internalAlert.deleteMany({ where: { clinicId: CENTRO, referenceId: { in: appts.map((a) => a.id) } } }).catch(() => undefined);
  await prisma.appointment.deleteMany({ where: { id: { in: appts.map((a) => a.id) } } });
  await prisma.treatmentPlan.deleteMany({ where: { patientId: { in: patients } } });
  await prisma.treatment.deleteMany({ where: { id: { in: treatments } } });
  await prisma.resource.deleteMany({ where: { id: { in: resources } } });
  await prisma.resource.updateMany({ where: { boxId: { in: BOXES } }, data: { status: "ACTIVE" } });
  await prisma.auditLog.deleteMany({ where: { clinicId: CENTRO, entityType: { in: ["resource", "treatment"] }, summary: { contains: String(stamp) } } }).catch(() => undefined);
  await prisma.patient.deleteMany({ where: { id: { in: patients } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("requisitos: alternativas, sin repetir un recurso y primero el que tiene menos opciones", () => {
  const slots = groupRequirements([
    { treatmentId: "t1", resourceId: "salaA", slot: 1 },
    { treatmentId: "t1", resourceId: "salaB", slot: 1 },
    { treatmentId: "t1", resourceId: "laser", slot: 2 },
    { treatmentId: "t2", resourceId: "salaA", slot: 1 },
  ]);
  assert.equal(slots.length, 3);
  // t2 solo acepta salaA: debe quedársela aunque t1 la tenga como primera opción.
  const r = pickResources(slots, () => true);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([...r.resourceIds].sort(), ["laser", "salaA", "salaB"]);
  const busy = pickResources(slots, (id) => id !== "laser");
  assert.equal(busy.ok, false);
  if (!busy.ok) assert.deepEqual(busy.failed.resourceIds, ["laser"]);
});

test("el mismo equipo a la misma hora en dos citas da choque; en mantención no se reserva", async () => {
  const laser = await newResource("Láser prueba", "EQUIPMENT");
  const [p1, p2, p3] = [await newPatient(1), await newPatient(2), await newPatient(3)];
  const slot = await eveningSlot(9);
  const a1 = await AppointmentsService.create({ clinicId: CENTRO, patientId: p1.id, doctorId: DOCS[0], boxId: BOXES[0], ...slot, resourceIds: [laser.id] });
  assert.deepEqual(a1.resources.map((r) => r.id), [laser.id]);
  await assert.rejects(
    AppointmentsService.create({ clinicId: CENTRO, patientId: p2.id, doctorId: DOCS[1], boxId: BOXES[1], ...slot, resourceIds: [laser.id] }),
    (e: Error) => e.name === "AppointmentConflictError" && /Láser prueba .* está ocupado de 21:00 a 21:30/.test(e.message),
  );
  // Sin el equipo, la misma hora con otro profesional y box sí se puede.
  const a2 = await AppointmentsService.create({ clinicId: CENTRO, patientId: p2.id, doctorId: DOCS[1], boxId: BOXES[1], ...slot });
  // Agregarle el equipo después también choca.
  await assert.rejects(AppointmentsService.update(a2.id, CENTRO, { resourceIds: [laser.id] }), /está ocupado/);
  // Al cancelar la primera, el equipo queda libre.
  await AppointmentsService.update(a1.id, CENTRO, { status: "CANCELLED" });
  const a2b = await AppointmentsService.update(a2.id, CENTRO, { resourceIds: [laser.id] });
  assert.deepEqual(a2b.resources.map((r) => r.id), [laser.id]);

  await ResourceService.update(CENTRO, laser.id, { status: "MAINTENANCE" }, ACTOR);
  const later = { startAt: new Date(slot.startAt.getTime() + 3_600_000), endAt: new Date(slot.endAt.getTime() + 3_600_000) };
  await assert.rejects(
    AppointmentsService.create({ clinicId: CENTRO, patientId: p3.id, doctorId: DOCS[2], boxId: BOXES[2], ...later, resourceIds: [laser.id] }),
    /en mantención/,
  );
  // Mover una cita que ya lo tenía a otra hora también se impide mientras está en mantención.
  await assert.rejects(AppointmentsService.update(a2.id, CENTRO, later), /en mantención/);
  await ResourceService.update(CENTRO, laser.id, { status: "ACTIVE" }, ACTOR);

  // Un box en mantención tampoco se agenda.
  await prisma.resource.updateMany({ where: { boxId: BOXES[2] }, data: { status: "MAINTENANCE" } });
  await assert.rejects(AppointmentsService.create({ clinicId: CENTRO, patientId: p3.id, doctorId: DOCS[2], boxId: BOXES[2], ...later }), /Box C está en mantención/);
  await prisma.resource.updateMany({ where: { boxId: BOXES[2] }, data: { status: "ACTIVE" } });

  const occ = await ResourceService.occupancy(CENTRO, slot.startAt, new Date(slot.endAt.getTime() + 1), 30);
  const row = occ.find((r) => r.id === laser.id);
  assert.equal(row?.appointments, 1);
  assert.equal(row?.occupancy, 100);
});

test("un tratamiento que pide «Sala 1 o Sala 2» toma la libre; si no queda ninguna, choque", async () => {
  const [s1, s2] = [await newResource("Sala prueba 1", "ROOM"), await newResource("Sala prueba 2", "ROOM")];
  const t = await prisma.treatment.create({ data: { clinicId: CENTRO, name: `Procedimiento prueba ${stamp}`, price: 10000 } });
  treatments.push(t.id);
  await ResourceService.setTreatmentRequirements(CENTRO, t.id, [[s1.id, s2.id]], ACTOR);
  const reqs = await ResourceService.treatmentRequirements(CENTRO);
  assert.equal(reqs.find((x) => x.id === t.id)?.requirements[0].options.length, 2);
  const box = await prisma.resource.findFirstOrThrow({ where: { clinicId: CENTRO, boxId: BOXES[0] }, select: { id: true } });
  await assert.rejects(ResourceService.setTreatmentRequirements(CENTRO, t.id, [[box.id]], ACTOR), /El box se elige al agendar/);

  const slot = await eveningSlot(11);
  const plan = async (i: number) => {
    const p = await newPatient(10 + i);
    return TreatmentPlansService.createContinuous({
      clinicId: CENTRO,
      patientId: p.id,
      name: `Plan prueba ${stamp} ${i}`,
      treatmentIds: [t.id],
      doctorId: DOCS[i],
      boxId: BOXES[i],
      firstSessionStartAt: slot.startAt,
      firstSessionEndAt: slot.endAt,
      totalSessions: 1,
      frequencyDays: 7,
    });
  };
  const used = async (planId: string) =>
    (await prisma.appointmentResource.findMany({ where: { appointment: { treatmentPlanId: planId } }, select: { resourceId: true } })).map((r) => r.resourceId);
  const pl1 = await plan(0);
  const pl2 = await plan(1);
  assert.deepEqual([...(await used(pl1.id)), ...(await used(pl2.id))].sort(), [s1.id, s2.id].sort());
  await assert.rejects(plan(2), /no hay ninguno libre entre Sala prueba 1 .* y Sala prueba 2/);
});

test("HTTP: los recursos requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/resources`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `status ${res.status}`);
});

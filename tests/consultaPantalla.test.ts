// Consulta en una sola pantalla · Horas libres de verdad, cierre que no se pierde, cambiar de tipo, salir sin escribir
// y «No vino» (con base de datos: crea su propia clínica y la borra al final).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.SESSION_SECRET ||= "solo-para-pruebas";
import { emptyClosure } from "../src/lib/clinical/closure";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { prisma } from "../src/lib/prisma";
import { getAtenciones } from "../src/server/atenciones/AtencionesService";
import { ConsultationsService } from "../src/server/consultations/ConsultationsService";
import { consultationDraftSchema } from "../src/server/consultations/consultationSchemas";
import { freeDays, planSessions } from "../src/server/consultations/followUpSlots";
import { openWalkIn } from "../src/server/consultations/walkIn";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { PrescriptionsService } from "../src/server/prescriptions/PrescriptionsService";
import { closeBusForTests } from "../src/server/realtime/bus";

const tag = `pantalla${Date.now().toString(36)}`;
const id = {} as Record<"clinic" | "box" | "box2" | "ana" | "patient" | "otro", string>;
let day = "";

let slot = 0;
async function appointment(over: Record<string, unknown> = {}) {
  slot += 1;
  const startAt = new Date(Date.now() - 3 * 86_400_000 + slot * 3_600_000);
  return (await prisma.appointment.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.ana, boxId: id.box, startAt, endAt: new Date(startAt.getTime() + 1_800_000), status: "SCHEDULED", ...over } as never })).id;
}
const at = (date: string, hour: string, minutes = 30) => {
  const startAt = chileLocalToDate(date, hour);
  return { startAt, endAt: new Date(startAt.getTime() + minutes * 60_000) };
};
const scope = (appointmentId: string) => ({ clinicId: id.clinic, doctorId: id.ana, appointmentId });
const start = (appointmentId: string, key = "medicina.control") => ConsultationsService.start({ ...scope(appointmentId), authorId: id.ana, input: { attentionTypeKey: key, consent: { signerName: "Paciente Prueba" } } });
const save = (appointmentId: string, draft: Record<string, unknown>) => ConsultationsService.saveDraft({ ...scope(appointmentId), draft: consultationDraftSchema.parse(draft) as never });
const boot = (appointmentId: string) => ConsultationsService.bootstrap({ ...scope(appointmentId), viewerId: id.ana } as never);
const search = (over: Record<string, unknown> = {}) => ({ clinicId: id.clinic, doctorId: id.ana, patientId: id.patient, boxId: id.box, minutes: 30, from: day, near: "10:00", ...over });
const opensOn = async (date: string) => ![0, 6].includes(weekdayOf(date)) && !(await HolidayService.closedDays(id.clinic, date, date)).has(date);

before(async () => {
  id.clinic = (await prisma.clinic.create({ data: { name: `Pantalla ${tag}`, city: "Prueba", openingTime: "09:00", closingTime: "18:00" } as never })).id;
  id.ana = (
    await prisma.user.create({
      data: {
        email: `ana.${tag}@prueba.test`, role: "DOCTOR", status: "ACTIVE", permissions: ["CLINICAL_VISITS", "AGENDA"],
        profile: { create: { firstName: "Ana", lastName: "Prueba" } },
        clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } },
        doctorProfile: { create: { isActive: true, rut: `ana-${tag}`, rutNormalized: `ana${tag}`, specialty: "Medicina general" } },
      } as never,
    })
  ).id;
  id.box = (await prisma.box.create({ data: { clinicId: id.clinic, name: "Box 1" } as never })).id;
  id.box2 = (await prisma.box.create({ data: { clinicId: id.clinic, name: "Box 2" } as never })).id;
  for (const who of ["patient", "otro"] as const) id[who] = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: who, lastName: "Prueba", run: `${who}${tag}`, runNormalized: `${who}${tag}` } as never })).id;
  day = addDaysToDateString(chileDateString(new Date()), 40);
  while (weekdayOf(day) !== 1 || !(await opensOn(day))) day = addDaysToDateString(day, 1);
});

after(async () => {
  const w = { where: { clinicId: id.clinic } };
  await prisma.prescription.deleteMany(w);
  await prisma.clinicalAccessLog.deleteMany(w);
  await prisma.clinicalRecordVersion.deleteMany(w);
  await prisma.observation.deleteMany(w);
  await prisma.clinicalVisit.deleteMany(w);
  await prisma.appointment.deleteMany(w);
  await prisma.treatmentPlan.deleteMany(w);
  await prisma.patientConsent.deleteMany(w);
  await prisma.patientBackground.deleteMany(w);
  await prisma.patient.deleteMany(w);
  await prisma.box.deleteMany(w);
  await prisma.auditLog.deleteMany(w);
  await prisma.user.deleteMany({ where: { email: { endsWith: `.${tag}@prueba.test` } } });
  await prisma.clinic.deleteMany({ where: { id: id.clinic } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("la hora que se propone está libre para el profesional, el paciente y el box, aunque falten meses", async () => {
  const first = await freeDays(search());
  assert.equal(first.days[0].date, day);
  assert.equal(first.suggested?.startAt, at(day, "10:00").startAt.toISOString(), "a la misma hora de hoy");
  assert.equal(first.suggested?.boxId, id.box, "en el mismo box");

  // Ocupado a esa hora: el profesional a las 10:00, el paciente a las 10:30 y el box a las 9:30.
  await appointment({ ...at(day, "10:00"), patientId: id.otro });
  const beto = await prisma.user.create({ data: { email: `beto.${tag}@prueba.test`, role: "DOCTOR", status: "ACTIVE", profile: { create: { firstName: "Beto", lastName: "P" } }, clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } } } as never });
  await appointment({ ...at(day, "10:30"), doctorId: beto.id, boxId: id.box2 });
  await appointment({ ...at(day, "09:30"), doctorId: beto.id, patientId: id.otro });
  const next = await freeDays(search());
  const times = next.days[0].slots.map((s) => s.time);
  assert.ok(!times.includes("10:00") && !times.includes("10:30"), "ni la del profesional ni la del paciente");
  assert.equal(next.days[0].slots.find((s) => s.time === "09:30")?.boxId, id.box2, "si su box está ocupado, ofrece otro libre");
  assert.equal(next.suggested?.startAt, at(day, "09:30").startAt.toISOString());
  const far = addDaysToDateString(chileDateString(new Date()), 182);
  assert.ok((await freeDays(search({ from: far }))).days.length > 0, "también a 6 meses");
});

test("varias sesiones: horas reales, sin feriados ni choques, y se agendan tal cual", async () => {
  const sessions = await planSessions({ ...search({ near: "15:00" }), total: 6, every: 3 });
  assert.equal(sessions.length, 6);
  for (const s of sessions) assert.ok(await opensOn(s.date), `${s.date} se atiende`);
  assert.equal(new Set(sessions.map((s) => s.date)).size, 6);
  assert.deepEqual(Array.from(new Set(sessions.slice(0, 2).map((s) => weekdayOf(s.date)))), [1, 4]);

  const cita = await appointment();
  const { id: visitId } = await start(cita);
  const plan = { mode: "plan" as const, name: "Kinesiología: hombro", startAt: sessions[0].startAt, durationMinutes: 30, boxId: id.box, totalSessions: 6, frequencyDays: 3, treatmentIds: [], notes: null, sessions: sessions.map(({ startAt, boxId }) => ({ startAt, boxId })) };
  const signed = await ConsultationsService.close({ ...scope(cita), authorId: id.ana, input: { visitId, draft: { sections: { chiefComplaint: "Hombro" }, vitals: {}, blocks: {} }, followUp: plan, charge: null, outcome: "COMPLETED" } });
  const rows = await prisma.appointment.findMany({ where: { treatmentPlanId: signed.createdPlanId }, orderBy: { startAt: "asc" }, select: { startAt: true } });
  assert.deepEqual(rows.map((r) => r.startAt.toISOString()), sessions.map((s) => s.startAt));
  // Una de esas horas ya no está: no se firma ni se agenda a medias.
  const other = await appointment();
  const { id: otherVisit } = await start(other);
  await assert.rejects(ConsultationsService.close({ ...scope(other), authorId: id.ana, input: { visitId: otherVisit, draft: { sections: {}, vitals: {}, blocks: {} }, followUp: plan, charge: null, outcome: "COMPLETED" } }), /[Cc]onflicto/);
  assert.equal(await prisma.treatmentPlan.count({ where: { clinicId: id.clinic } }), 1);
});

test("lo elegido para después sobrevive a recargar, va cifrado y se borra al firmar", async () => {
  const cita = await appointment({ notes: "Dolor de espalda" });
  const { id: visitId } = await start(cita);
  const opened = await boot(cita);
  assert.deepEqual(opened.prefilled, ["chiefComplaint"], "el motivo de la reserva se avisa para guardarlo con el primer cambio");
  assert.equal(await prisma.observation.count({ where: { clinicalVisitId: visitId } }), 0, "abrir no escribe nada");
  assert.equal(opened.version, 0);

  const closure = { ...emptyClosure(30), next: "single", after: 28, notes: "Traer exámenes", referTo: "Cardiología" };
  const { version } = await save(cita, { sections: { anamnesis: "Hace 3 días" }, closure });
  const again = await boot(cita);
  assert.equal(again.closure?.next, "single");
  assert.equal(again.closure?.notes, "Traer exámenes");
  assert.equal(again.version, version);
  const row = await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closureDraft: true } });
  assert.ok(row.closureDraft && !row.closureDraft.includes("Cardiología"));
  // Guardar solo lo elegido, sin texto nuevo, tampoco pierde la versión.
  assert.equal((await save(cita, { closure: { ...closure, after: 14 } })).version, version);
  assert.equal((await boot(cita)).draft.sections.anamnesis, "Hace 3 días", "guardar una parte no borra el resto");

  await ConsultationsService.close({ ...scope(cita), authorId: id.ana, input: { visitId, draft: { sections: {}, vitals: {}, blocks: {} }, followUp: null, charge: null, outcome: "COMPLETED" } });
  assert.equal((await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closureDraft: true } })).closureDraft, null);
});

test("cambiar de tipo con la consulta empezada conserva lo escrito y queda en el historial", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  await save(cita, { sections: { chiefComplaint: "Ansiedad", anamnesis: "Duerme mal", diagnosis: "Insomnio" }, vitals: { heartRate: "80" } });
  const { moved } = await ConsultationsService.changeType({ ...scope(cita), key: "psicologia.seguimiento" }).catch((e) => assert.fail(String(e)));
  assert.deepEqual(moved, ["Historia", "Diagnóstico"]);
  const now = await boot(cita);
  assert.equal(now.attention.selected?.key, "psicologia.seguimiento");
  assert.equal((await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId } })).attentionTypeKey, "psicologia.seguimiento");
  assert.equal(now.draft.sections.anamnesis ?? "", "");
  assert.ok(Object.values(now.draft.blocks ?? {}).includes("Historia: Duerme mal\nDiagnóstico: Insomnio"));
  assert.equal(now.draft.sections.chiefComplaint, "Ansiedad");
  assert.equal(now.draft.vitals.heartRate, "80");
  await assert.rejects(ConsultationsService.changeType({ ...scope(cita), key: "no.existe" }), /tipo de atención válido/);
});

test("salir sin escribir la deja como si no se hubiera abierto; con algo escrito, no se borra nada", async () => {
  const now = new Date();
  const cita = await appointment({ startAt: now, endAt: new Date(now.getTime() + 1_800_000) });
  const { id: visitId } = await start(cita);
  const seated = await prisma.appointment.findUniqueOrThrow({ where: { id: cita }, select: { status: true, inAttentionAt: true } });
  assert.equal(seated.status, "CONFIRMED");
  assert.ok(seated.inAttentionAt, "al abrirla, todas las pantallas la muestran en atención");
  await ConsultationsService.leave(scope(cita));
  const left = await prisma.appointment.findUniqueOrThrow({ where: { id: cita }, select: { inAttentionAt: true, calledAt: true, arrivedAt: true } });
  assert.deepEqual(left, { inAttentionAt: null, calledAt: null, arrivedAt: null });
  const { open } = await getAtenciones({ clinicId: id.clinic, userId: id.ana } as never);
  assert.ok(!open.some((v) => v.id === visitId), "no queda como pendiente de firmar");
  assert.equal((await boot(cita)).visit, null, "vuelve a la entrada");

  await start(cita);
  await save(cita, { sections: { chiefComplaint: "Tos" } });
  await assert.rejects(ConsultationsService.leave(scope(cita)), /ya tiene algo escrito/);
  assert.equal((await boot(cita)).draft.sections.chiefComplaint, "Tos");
});

test("«Atender ahora» por error: al salir se va también la cita que se creó sola", async () => {
  const persona = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Equivocada", lastName: "Prueba", run: `e${tag}`, runNormalized: `e${tag}` } as never })).id;
  const { appointmentId } = await openWalkIn({ clinicId: id.clinic, doctorId: id.ana, patientId: persona });
  await start(appointmentId);
  await ConsultationsService.leave(scope(appointmentId));
  assert.equal(await prisma.appointment.count({ where: { patientId: persona } }), 0);
  assert.equal(await prisma.clinicalVisit.count({ where: { patientId: persona } }), 0);
  // Con algo escrito y después borrado, queda: su historial de cambios no se pierde.
  const again = (await openWalkIn({ clinicId: id.clinic, doctorId: id.ana, patientId: persona })).appointmentId;
  await start(again);
  await save(again, { sections: { chiefComplaint: "Fiebre" } });
  await save(again, { sections: { chiefComplaint: "" } });
  await ConsultationsService.leave(scope(again));
  assert.equal(await prisma.clinicalVisit.count({ where: { patientId: persona } }), 1);
});

test("«No vino» sin abrir la atención; antes de la hora no se puede", async () => {
  const cita = await appointment();
  await ConsultationsService.noShow(scope(cita));
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: cita }, select: { status: true } })).status, "NO_SHOW");
  await assert.rejects(ConsultationsService.noShow(scope(cita)), /ya está cerrada/);
  const later = await appointment(at(addDaysToDateString(day, 1), "11:00"));
  await assert.rejects(ConsultationsService.noShow(scope(later)), /Todavía no es la hora/);
  // Si ya se había abierto, se cierra como ausencia.
  const opened = await appointment();
  await start(opened);
  await ConsultationsService.noShow(scope(opened));
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: opened }, select: { status: true } })).status, "NO_SHOW");
});

test("diagnósticos usados: solo los que se repiten", async () => {
  for (const diagnosis of ["Rinitis alérgica", "Rinitis alérgica ", "Vive con su hermana Marta"]) {
    const cita = await appointment();
    const { id: visitId } = await start(cita);
    await ConsultationsService.close({ ...scope(cita), authorId: id.ana, input: { visitId, draft: { sections: { diagnosis, diagnosisCode: "J30.4" }, vitals: {}, blocks: {} }, followUp: null, charge: null, outcome: "COMPLETED" } });
  }
  const used = await ConsultationsService.usedDiagnoses({ clinicId: id.clinic, doctorId: id.ana });
  assert.deepEqual(used, [{ text: "Rinitis alérgica", code: "J30.4", uses: 2 }]);
});

test("el historial no cuenta las que se abrieron sin escribir ni las ausencias", async () => {
  const persona = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Historial", lastName: "Prueba", run: `h${tag}`, runNormalized: `h${tag}` } as never })).id;
  const sign = async (outcome: "COMPLETED" | "NO_SHOW") => {
    const cita = await appointment({ patientId: persona });
    const { id: visitId } = await start(cita);
    await ConsultationsService.close({ ...scope(cita), authorId: id.ana, input: { visitId, draft: { sections: outcome === "COMPLETED" ? { diagnosis: "Asma" } : {}, vitals: {}, blocks: {} }, followUp: null, charge: null, outcome } });
  };
  await sign("COMPLETED");
  await sign("NO_SHOW");
  const blank = await appointment({ patientId: persona });
  await start(blank);
  await ConsultationsService.leave(scope(blank));
  const { history } = await boot(await appointment({ patientId: persona }));
  assert.equal(history.totalVisits, 1);
  assert.deepEqual(history.timeline.map((v) => [v.diagnosis, v.signed, v.attentionName]), [["Asma", true, "Control"]]);
});

test("quien no puede recetar no emite recetas; sin profesión anotada, se le pide completarla", async () => {
  const actor = { clinicId: id.clinic, userId: id.ana, role: "DOCTOR" } as never;
  assert.deepEqual([(await PrescriptionsService.setup(actor, id.patient)).canPrescribe, (await PrescriptionsService.setup(actor, id.patient)).askProfession], [true, false]);
  await prisma.doctorProfile.update({ where: { userId: id.ana }, data: { specialty: "Kinesiología" } });
  assert.equal((await PrescriptionsService.setup(actor, id.patient)).canPrescribe, false);
  await prisma.doctorProfile.update({ where: { userId: id.ana }, data: { specialty: null } });
  const unknown = await PrescriptionsService.setup(actor, id.patient);
  assert.deepEqual([unknown.canPrescribe, unknown.askProfession], [true, true]);
});

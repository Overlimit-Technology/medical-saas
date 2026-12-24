// Fase A médica · La firma guarda todo o nada y una sola vez, su copia no cambia, y la atención sin cita entra directo
// a la consulta (con base de datos: crea su propia clínica y la borra al final).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.SESSION_SECRET ||= "solo-para-pruebas";
import { attentionCopy } from "../src/lib/clinical/attentionCopy";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { prisma } from "../src/lib/prisma";
import type { ConsultationClosureInput } from "../src/domain/consultations/entities/Consultation";
import { AttentionTypesService } from "../src/server/clinical/AttentionTypesService";
import { ClinicalHistoryService } from "../src/server/clinical/ClinicalHistoryService";
import { VisitClosedError } from "../src/server/clinical/ClinicalVersions";
import { ConsultationsService } from "../src/server/consultations/ConsultationsService";
import { openWalkIn } from "../src/server/consultations/walkIn";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { closeBusForTests } from "../src/server/realtime/bus";
import { encryptField } from "../src/server/security/fieldCrypto";

const tag = `firma${Date.now().toString(36)}`;
const id = {} as Record<"clinic" | "other" | "box" | "ana" | "beto" | "patient", string>;
let typeKey = "";
let controlDay = "";

async function doctor(who: "ana" | "beto") {
  const u = await prisma.user.create({
    data: {
      email: `${who}.${tag}@prueba.test`, role: "DOCTOR", status: "ACTIVE", permissions: ["CLINICAL_VISITS", "AGENDA"],
      profile: { create: { firstName: who, lastName: "Prueba" } },
      clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } },
      doctorProfile: { create: { isActive: true, rut: `${who}-${tag}`, rutNormalized: `${who}${tag}` } },
    } as never,
  });
  id[who] = u.id;
}

let slot = 0;
/** Una cita distinta para cada prueba, ya pasada, para que no choquen entre ellas. */
async function appointment(over: Record<string, unknown> = {}) {
  slot += 1;
  const startAt = new Date(Date.now() - 3 * 86_400_000 + slot * 3_600_000);
  return (await prisma.appointment.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.ana, boxId: id.box, startAt, endAt: new Date(startAt.getTime() + 1_800_000), status: "CONFIRMED", ...over } as never })).id;
}
const scope = (appointmentId: string) => ({ clinicId: id.clinic, doctorId: id.ana, appointmentId });
const start = (appointmentId: string) => ConsultationsService.start({ ...scope(appointmentId), authorId: id.ana, input: { attentionTypeKey: typeKey, consent: { signerName: "Paciente Prueba" } } });
const written = (sections: Record<string, string> = {}, vitals: Record<string, string> = {}) => ({ sections: { chiefComplaint: "Control de presión", diagnosis: "Hipertensión", privateNote: "SOLO-PARA-MI", ...sections }, vitals, blocks: {} });
const sign = (appointmentId: string, visitId: string, over: Partial<ConsultationClosureInput> = {}) =>
  ConsultationsService.close({ ...scope(appointmentId), authorId: id.ana, input: { visitId, draft: written(), followUp: null, charge: null, outcome: "COMPLETED", ...over } as ConsultationClosureInput });
const control = (hour: string, over: Record<string, unknown> = {}) => ({ mode: "single" as const, startAt: chileLocalToDate(controlDay, hour).toISOString(), durationMinutes: 30, boxId: id.box, notes: null, ...over });
const futures = () => prisma.appointment.count({ where: { clinicId: id.clinic, startAt: { gt: new Date(Date.now() + 86_400_000) } } });

before(async () => {
  id.clinic = (await prisma.clinic.create({ data: { name: `Firma ${tag}`, city: "Prueba" } })).id;
  id.other = (await prisma.clinic.create({ data: { name: `Otra ${tag}`, city: "Prueba" } })).id;
  await doctor("ana");
  await doctor("beto");
  id.box = (await prisma.box.create({ data: { clinicId: id.clinic, name: "Box 1" } as never })).id;
  id.patient = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Paciente", lastName: "Prueba", run: tag, runNormalized: tag } as never })).id;
  await prisma.patientBackground.create({ data: { clinicId: id.clinic, patientId: id.patient, updatedById: id.ana, data: encryptField(JSON.stringify({ allergies: "Penicilina", diseases: "", medications: "", surgeries: "" })) } });
  typeKey = (await AttentionTypesService.listFor({ clinicId: id.clinic, userId: id.ana })).types[0].key;
  controlDay = addDaysToDateString(chileDateString(new Date()), 9);
  while ([0, 6].includes(weekdayOf(controlDay)) || (await HolidayService.closedDays(id.clinic, controlDay, controlDay)).has(controlDay)) controlDay = addDaysToDateString(controlDay, 1);
});

after(async () => {
  const w = { where: { clinicId: { in: [id.clinic, id.other] } } };
  await prisma.prescription.deleteMany(w);
  await prisma.clinicalAccessLog.deleteMany(w);
  await prisma.clinicalAddendum.deleteMany(w);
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
  await prisma.clinic.deleteMany({ where: { id: { in: [id.clinic, id.other] } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("la copia del documento no lleva notas internas ni la receta pegada como texto", () => {
  const copy = attentionCopy({
    clinicName: "Clínica", startAt: new Date(0).toISOString(), doctor: { name: "Ana", specialty: null, rut: null, signature: null }, patient: { fullName: "P", run: "1-9", age: 40, gender: null },
    attention: null, allergies: "Penicilina", previousFields: {},
    draft: { sections: { chiefComplaint: "Tos", privateNote: "SOLO-PARA-MI", aiNotes: "BORRADOR-IA", prescription: "Receta N.º 1\nParacetamol\n\nReposo" }, vitals: {}, blocks: {} },
    prescriptions: [{ text: "Receta N.º 1\nParacetamol", voided: false }, { text: "Receta N.º 2\nAnulada", voided: true }],
  });
  const all = JSON.stringify(copy);
  assert.ok(!all.includes("SOLO-PARA-MI") && !all.includes("BORRADOR-IA"));
  assert.deepEqual(copy.prescriptions, ["Receta N.º 1\nParacetamol"], "solo las que siguen vigentes");
  assert.equal(copy.handwritten, "Reposo", "lo escrito a mano se conserva aparte");
});

test("dos firmas a la vez, y una tercera después: un solo control y la misma respuesta", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  const before = await futures();
  const [a, b] = await Promise.all([sign(cita, visitId, { followUp: control("10:00") }), sign(cita, visitId, { followUp: control("10:00") })]);
  assert.deepEqual(a, b);
  assert.deepEqual(await sign(cita, visitId, { followUp: control("10:00") }), a);
  assert.equal(await futures(), before + 1, "un solo control");
  assert.ok(a.followUpAppointmentId && a.document);
  assert.equal(a.document.allergies, "Penicilina");
  assert.ok(!JSON.stringify(a.document).includes("SOLO-PARA-MI"));
  const visit = await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closedAt: true, closedById: true, signedCopy: true } });
  assert.equal(visit.closedAt?.toISOString(), a.closedAt);
  assert.equal(visit.closedById, id.ana);
  assert.ok(visit.signedCopy && !visit.signedCopy.includes("Hipertensión"), "la copia va cifrada");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: cita }, select: { status: true } })).status, "COMPLETED");
});

test("si el control choca con otra cita no se firma nada, y lo escrito queda guardado", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  const at = chileLocalToDate(controlDay, "12:00");
  await appointment({ startAt: at, endAt: new Date(at.getTime() + 1_800_000) });
  const before = await futures();
  await assert.rejects(sign(cita, visitId, { draft: written({ anamnesis: "Lo que alcancé a escribir" }), followUp: control("12:00") }));
  assert.equal((await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closedAt: true } })).closedAt, null);
  assert.equal(await prisma.observation.count({ where: { clinicalVisitId: visitId, status: "FINAL" } }), 0);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: cita }, select: { status: true } })).status, "CONFIRMED");
  assert.equal(await futures(), before);
  const boot = await ConsultationsService.bootstrap({ ...scope(cita), viewerId: id.ana } as never);
  assert.equal(boot.draft.sections.anamnesis, "Lo que alcancé a escribir");
  // Con otra hora, firma.
  assert.ok((await sign(cita, visitId, { followUp: control("13:00") })).followUpAppointmentId);
});

test("el plan de sesiones también es todo o nada", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  const plan = { mode: "plan" as const, name: "Control mensual", startAt: chileLocalToDate(controlDay, "15:00").toISOString(), durationMinutes: 30, boxId: id.box, totalSessions: 3, frequencyDays: 7, treatmentIds: [] as string[], notes: null };
  await assert.rejects(sign(cita, visitId, { followUp: { ...plan, boxId: "no-existe" } }));
  assert.equal(await prisma.treatmentPlan.count({ where: { clinicId: id.clinic } }), 0);
  assert.equal((await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closedAt: true } })).closedAt, null);
  const signed = await sign(cita, visitId, { followUp: plan });
  assert.ok(signed.createdPlanId && signed.followUpAppointmentId);
  assert.equal(await prisma.appointment.count({ where: { treatmentPlanId: signed.createdPlanId } }), 3);
});

test("un signo vital imposible no deja firmar; con la coma en su lugar, sí", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  await assert.rejects(sign(cita, visitId, { draft: written({}, { temperature: "387" }) }), /387/);
  await assert.rejects(sign(cita, visitId, { draft: written({}, { systolicBp: "80", diastolicBp: "120" }) }), /al revés/);
  assert.equal((await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: visitId }, select: { closedAt: true } })).closedAt, null);
  const signed = await sign(cita, visitId, { draft: written({}, { temperature: "38,7" }) });
  assert.equal(signed.document?.draft.vitals.temperature, "38,7", "se guarda y se lee con coma");
});

test("lo firmado no cambia: ni guardando después, ni si se edita al paciente; las correcciones van aparte", async () => {
  const cita = await appointment();
  const { id: visitId } = await start(cita);
  await prisma.prescription.create({
    data: { clinicId: id.clinic, patientId: id.patient, number: 1, appointmentId: cita, doctorId: id.ana, createdById: id.ana, drugKeys: ["paracetamol"], items: encryptField(JSON.stringify([{ name: "Paracetamol", presentation: "comprimido 500 mg", dose: "1 comprimido", route: "Oral", frequency: "Cada 8 horas", duration: "Por 3 días", quantity: "", instructions: "" }])) } as never,
  });
  await sign(cita, visitId);
  await assert.rejects(ConsultationsService.saveDraft({ ...scope(cita), draft: written({ diagnosis: "Otra cosa" }) }), VisitClosedError);

  await prisma.patient.update({ where: { id: id.patient }, data: { firstName: "Nombre", lastName: "Cambiado" } });
  await ClinicalHistoryService.addAddendum({ clinicId: id.clinic, visitId, authorId: id.ana, text: "Se omitió: también refiere mareos." });
  // El mismo enlace sirve con la atención o con su cita.
  assert.equal(await ConsultationsService.signedVisitId(id.clinic, cita), visitId);
  assert.equal(await ConsultationsService.signedVisitId(id.clinic, visitId), visitId);
  assert.equal(await ConsultationsService.signedVisitId(id.other, visitId), null, "otra clínica no la encuentra");
  const item = await ConsultationsService.signedDocument({ clinicId: id.clinic, visitId });
  assert.equal(item.document?.patient.fullName, "Paciente Prueba", "el documento conserva el nombre de ese día");
  assert.equal(item.document?.draft.sections.diagnosis, "Hipertensión");
  assert.match(item.document?.prescriptions[0] ?? "", /Paracetamol/);
  assert.equal(item.rebuilt, false);
  assert.deepEqual((await ClinicalHistoryService.corrections(id.clinic, visitId)).map((c) => [c.author, c.text]), [["ana Prueba", "Se omitió: también refiere mareos."]]);
  await prisma.patient.update({ where: { id: id.patient }, data: { firstName: "Paciente", lastName: "Prueba" } });
});

test("las firmadas antes de guardar copias también se abren, y se avisa; una ausencia no tiene documento", async () => {
  const old = await appointment();
  const { id: visitId } = await start(old);
  await sign(old, visitId, { draft: written({ anamnesis: "De antes" }, { temperature: "36,5" }) });
  await prisma.clinicalVisit.update({ where: { id: visitId }, data: { signedCopy: null, closedAt: null } });
  const item = await ConsultationsService.signedDocument({ clinicId: id.clinic, visitId: (await ConsultationsService.signedVisitId(id.clinic, old))! });
  assert.equal(item.rebuilt, true);
  assert.equal(item.document?.draft.sections.anamnesis, "De antes");
  assert.equal(item.document?.draft.vitals.temperature, "36,5");
  assert.ok(!JSON.stringify(item).includes("SOLO-PARA-MI"));

  const absent = await appointment();
  const visit = await start(absent);
  assert.equal((await sign(absent, visit.id, { outcome: "NO_SHOW", draft: { sections: {}, vitals: {}, blocks: {} } })).document, null);
  const gone = await ConsultationsService.signedDocument({ clinicId: id.clinic, visitId: visit.id });
  assert.equal(gone.noShow, true);
  assert.equal(gone.document, null);
  assert.ok(!(await ClinicalHistoryService.signedVisits(id.clinic, id.patient, id.ana)).some((v) => v.id === visit.id), "una ausencia no sale entre las atenciones");
});

test("sin cita: deja la cita de ahora y repetir no crea otra; si ya tenía hora hoy, es esa", async () => {
  const input = { clinicId: id.clinic, doctorId: id.beto, patientId: id.patient };
  const [a, b] = await Promise.all([openWalkIn(input), openWalkIn(input)]);
  assert.equal(a.appointmentId, b.appointmentId);
  assert.deepEqual([a.created, b.created].sort(), [false, true]);
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: a.appointmentId } });
  assert.equal(row.status, "CONFIRMED");
  assert.equal(row.boxId, id.box);
  assert.ok(row.inAttentionAt && Math.abs(row.startAt.getTime() - Date.now()) < 6 * 60_000);
  assert.equal(chileDateString(row.startAt), chileDateString(new Date()));
  // Se atiende y se firma como cualquier otra.
  const visit = await ConsultationsService.start({ clinicId: id.clinic, doctorId: id.beto, appointmentId: a.appointmentId, authorId: id.beto, input: { attentionTypeKey: typeKey, consent: { signerName: "Paciente Prueba" } } });
  const signed = await ConsultationsService.close({ clinicId: id.clinic, doctorId: id.beto, authorId: id.beto, appointmentId: a.appointmentId, input: { visitId: visit.id, draft: written(), followUp: null, charge: null, outcome: "COMPLETED" } });
  assert.equal(signed.appointmentStatus, "COMPLETED");
  assert.notEqual((await openWalkIn(input)).appointmentId, a.appointmentId, "si vuelve el mismo día, es otra atención");
});

test("sin cita: una que quedó abierta conserva su día, y nadie abre a una persona de otra clínica", async () => {
  const startedAt = new Date(Date.now() - 2 * 86_400_000);
  const loose = await prisma.clinicalVisit.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.beto, startedAt }, select: { id: true } });
  const { appointmentId } = await openWalkIn({ clinicId: id.clinic, doctorId: id.beto, patientId: id.patient, visitId: loose.id });
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { clinicalVisits: { select: { id: true } } } });
  assert.equal(chileDateString(row.startAt), chileDateString(startedAt));
  assert.deepEqual(row.clinicalVisits.map((v) => v.id), [loose.id]);
  assert.equal((await openWalkIn({ clinicId: id.clinic, doctorId: id.beto, patientId: id.patient, visitId: loose.id })).appointmentId, appointmentId);
  await assert.rejects(openWalkIn({ clinicId: id.clinic, doctorId: id.ana, patientId: id.patient, visitId: loose.id }), /no encontrada/, "no se toma la de otra persona");
  await assert.rejects(openWalkIn({ clinicId: id.other, doctorId: id.beto, patientId: id.patient }), /No encontramos/);
});

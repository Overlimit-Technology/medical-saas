// PA03: historial de cambios (versiones cifradas, agrupadas por autor y con conflicto), anexos a atenciones
// cerradas y adjuntos. Las unitarias no tocan la base; las de integración usan MediGest Centro con un paciente y una
// cita de prueba a las 21:00 (fuera del horario) y borran todo al final. Adjuntos en almacenamiento local.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.IMAGING_STORAGE = "local";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { ConsultationsService } from "../src/server/consultations/ConsultationsService";
import { AttentionTypesService } from "../src/server/clinical/AttentionTypesService";
import { ClinicalConflictError, assertNoConflict, diffValues, mergeDiffs, readDiff, recordVersion } from "../src/server/clinical/ClinicalVersions";
import { ClinicalHistoryError, ClinicalHistoryService } from "../src/server/clinical/ClinicalHistoryService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const OTHER = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
let dbOk = false;
let patientId: string | null = null;
let appointmentId: string | null = null;
let visitId: string | null = null;

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({ data: { clinicId: CENTRO, firstName: "Historial", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KH${Date.now()}` } });
  patientId = p.id;
  let day = addDaysToDateString(chileDateString(new Date()), 11);
  while (weekdayOf(day) === 0 || (await HolidayService.closedDays(CENTRO, day, day)).has(day)) day = addDaysToDateString(day, 1);
  const startAt = chileLocalToDate(day, "21:00");
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000) });
  appointmentId = a.id;
});

after(async () => {
  if (dbOk && patientId) {
    const files = await prisma.clinicalAttachment.findMany({ where: { patientId }, select: { storageKey: true } });
    await prisma.storedFile.deleteMany({ where: { clinicId: CENTRO, storageKey: { in: files.map((f) => f.storageKey) } } });
    await prisma.clinicalAttachment.deleteMany({ where: { patientId } });
    await prisma.clinicalAddendum.deleteMany({ where: { patientId } });
    await prisma.clinicalRecordVersion.deleteMany({ where: { patientId } });
    await prisma.observation.deleteMany({ where: { patientId } });
    await prisma.clinicalVisit.deleteMany({ where: { patientId } });
    await prisma.patientConsent.deleteMany({ where: { patientId } });
    if (appointmentId) await prisma.appointment.deleteMany({ where: { id: appointmentId } });
    await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
  }
  await closeBusForTests();
  await prisma.$disconnect();
});

test("diferencias: solo lo que cambió; al agrupar se conserva el «antes» original y se quita lo que volvió atrás", () => {
  assert.deepEqual(diffValues({ a: "1", b: "x" }, { a: "1", b: "y", c: "nuevo" }), { b: { before: "x", after: "y" }, c: { before: "", after: "nuevo" } });
  assert.deepEqual(diffValues({ a: "1" }, {}, ["a"]), { a: { before: "1", after: "" } }, "borrar un campo también es un cambio");
  assert.deepEqual(diffValues({ a: " 1 " }, { a: "1" }), {}, "espacios no cuentan");
  const merged = mergeDiffs({ b: { before: "x", after: "y" }, d: { before: "1", after: "2" } }, { b: { before: "y", after: "z" }, d: { before: "2", after: "1" } });
  assert.deepEqual(merged, { b: { before: "x", after: "z" } });
});

test("la atención guarda versiones cifradas; el autoguardado de la misma persona se agrupa", async (t) => {
  if (!dbOk || !appointmentId) return t.skip("base no disponible");
  const { types } = await AttentionTypesService.listFor({ clinicId: CENTRO, userId: DOCTOR });
  const visit = await ConsultationsService.start({ clinicId: CENTRO, doctorId: DOCTOR, appointmentId, authorId: DOCTOR, input: { attentionTypeKey: types[0].key, consent: { signerName: "Historial Prueba" } } });
  visitId = visit.id;
  const scope = { clinicId: CENTRO, doctorId: DOCTOR, appointmentId };
  const v1 = await ConsultationsService.saveDraft({ ...scope, draft: { sections: { anamnesis: "Dolor lumbar leve" }, vitals: {}, blocks: {} } });
  assert.equal(v1.version, 1);
  const v2 = await ConsultationsService.saveDraft({ ...scope, baseVersion: 1, draft: { sections: { anamnesis: "Dolor lumbar moderado" }, vitals: {}, blocks: {} } });
  assert.equal(v2.version, 1, "misma persona dentro de 10 minutos: misma versión");
  const rows = await prisma.clinicalRecordVersion.findMany({ where: { recordType: "consultation", recordId: visit.id } });
  assert.equal(rows.length, 1);
  assert.ok(!rows[0].diff.includes("lumbar"), "las diferencias van cifradas");
  const diff = readDiff(rows[0].diff);
  const field = Object.keys(diff)[0];
  assert.deepEqual(diff[field], { before: "", after: "Dolor lumbar moderado" });
  assert.deepEqual(rows[0].changedFields, [field]);
  // Sin cambios: no escribe otra versión.
  await ConsultationsService.saveDraft({ ...scope, baseVersion: 1, draft: { sections: { anamnesis: "Dolor lumbar moderado" }, vitals: {}, blocks: {} } });
  assert.equal(await prisma.clinicalRecordVersion.count({ where: { recordId: visit.id } }), 1);
});

test("otra persona editó desde la versión de la pantalla: conflicto (409)", async (t) => {
  if (!dbOk || !visitId || !patientId) return t.skip("base no disponible");
  // Otra persona guarda una versión nueva.
  await recordVersion(prisma, { clinicId: CENTRO, patientId, recordType: "consultation", recordId: visitId, authorId: OTHER, diff: { Nota: { before: "a", after: "b" } } });
  await assert.rejects(assertNoConflict(prisma, { recordType: "consultation", recordId: visitId, baseVersion: 1, authorId: DOCTOR }), ClinicalConflictError);
  await assert.rejects(
    ConsultationsService.saveDraft({ clinicId: CENTRO, doctorId: DOCTOR, appointmentId: appointmentId!, baseVersion: 1, draft: { sections: { anamnesis: "pisaría lo de otra persona" }, vitals: {}, blocks: {} } }),
    ClinicalConflictError,
  );
  // Con la versión al día, sí guarda (y abre una versión nueva porque la anterior es de otra persona).
  const ok = await ConsultationsService.saveDraft({ clinicId: CENTRO, doctorId: DOCTOR, appointmentId: appointmentId!, baseVersion: 2, draft: { sections: { anamnesis: "Dolor lumbar leve otra vez" }, vitals: {}, blocks: {} } });
  assert.equal(ok.version, 3);
});

test("anexo: no en una atención abierta; en una cerrada se guarda cifrado y aparece en el historial", async (t) => {
  if (!dbOk || !visitId || !patientId) return t.skip("base no disponible");
  await assert.rejects(ClinicalHistoryService.addAddendum({ clinicId: CENTRO, visitId, authorId: DOCTOR, text: "Corrección" }), (e) => e instanceof ClinicalHistoryError && e.status === 409);
  // Cierre simulado: el borrador pasa a final (como hace close).
  await prisma.observation.updateMany({ where: { clinicalVisitId: visitId, status: "PRELIMINARY" }, data: { status: "FINAL" } });
  const finalBefore = await prisma.observation.findMany({ where: { clinicalVisitId: visitId }, select: { id: true, valueString: true } });
  const add = await ClinicalHistoryService.addAddendum({ clinicId: CENTRO, visitId, authorId: DOCTOR, text: "Se omitió: dolor irradiado a pierna derecha." });
  const row = await prisma.clinicalAddendum.findUnique({ where: { id: add.id } });
  assert.ok(row && !row.text.includes("irradiado"), "el anexo va cifrado");
  const finalAfter = await prisma.observation.findMany({ where: { clinicalVisitId: visitId }, select: { id: true, valueString: true } });
  assert.deepEqual(finalAfter, finalBefore, "lo cerrado no cambia");
  await assert.rejects(ClinicalHistoryService.addAddendum({ clinicId: "seed_cm_clinic_norte", visitId, authorId: DOCTOR, text: "otra sede" }), (e) => e instanceof ClinicalHistoryError && e.status === 404);
  const history = await ClinicalHistoryService.history(CENTRO, patientId, DOCTOR);
  assert.ok(history.some((h) => h.type === "addendum" && h.text.includes("irradiado")));
  assert.equal(history.filter((h) => h.type === "version").length, 3, "la propia, la de otra persona y la que siguió");
  assert.deepEqual((await ClinicalHistoryService.closedVisits(CENTRO, patientId, DOCTOR)).map((v) => v.id), [visitId]);
});

test("adjunto: PDF privado en la atención, descuenta espacio y se lee por la ruta", async (t) => {
  if (!dbOk || !visitId) return t.skip("base no disponible");
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF", "latin1");
  const item = await ClinicalHistoryService.addAttachment({ clinicId: CENTRO, visitId, uploadedById: DOCTOR, uploaderRole: "DOCTOR", name: "Hemograma", buffer: pdf });
  const stored = await prisma.storedFile.findFirst({ where: { ownerType: "ClinicalAttachment", ownerId: item.id } });
  assert.equal(stored?.category, "ATTACHMENT");
  assert.equal(stored?.status, "COMMITTED");
  const list = await ClinicalHistoryService.listAttachments(CENTRO, visitId);
  assert.deepEqual(list.items.map((i) => i.name), ["Hemograma"]);
  const file = await ClinicalHistoryService.attachmentFile(CENTRO, visitId, item.id);
  assert.ok(file.buffer.equals(pdf));
  await assert.rejects(ClinicalHistoryService.addAttachment({ clinicId: CENTRO, visitId, uploadedById: DOCTOR, uploaderRole: "DOCTOR", name: "x", buffer: Buffer.from("<html>", "latin1") }), (e) => e instanceof ClinicalHistoryError && e.status === 415);
  await assert.rejects(ClinicalHistoryService.attachmentFile("seed_cm_clinic_norte", visitId, item.id), (e) => e instanceof ClinicalHistoryError && e.status === 404);
});

test("HTTP: historial, anexos y adjuntos requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/patients/x/clinical-history`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `historial ${res.status}`);
  for (const [url, method] of [["/api/clinical-visits/x/addenda", "POST"], ["/api/clinical-visits/x/attachments", "GET"], ["/api/clinical-visits/x/attachments/y/file", "GET"]] as const) {
    const r = await fetch(`${BASE_URL}${url}`, { method, redirect: "manual" });
    assert.ok([401, 403].includes(r.status), `${url} ${r.status}`);
  }
});

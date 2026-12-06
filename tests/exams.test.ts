// GC04: órdenes de examen. Unitarias de los cambios de estado, el avance de resultados parciales, los valores (con la
// marca de fuera de rango puesta a mano) y la revisión del PDF; contra la base (MediGest Centro): crear la orden con su
// PDF, entregarla, adjuntar un resultado parcial (exige confirmar el paciente), ver la alerta del profesional, revisar
// y anular. Borra lo creado al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.IMAGING_STORAGE = "local";
process.env.MAIL_DRY_RUN = "1";
import { prisma } from "../src/lib/prisma";
import { ExamRuleError, hasOutOfRange, isPdf, nextExamStatus, parseResultValues, resultProgress } from "../src/lib/exams/examOrders";
import { ExamError, ExamOrdersService } from "../src/server/exams/ExamOrdersService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const ADMIN = "seed_cm_usr_admin";
let dbOk = false;
let patientId: string | null = null;
const createdLabs: string[] = [];

test("estados: enviar, resultado, revisar y anular", () => {
  assert.equal(nextExamStatus("REQUESTED", "SEND"), "SENT");
  assert.equal(nextExamStatus("SENT", "SEND"), "SENT");
  assert.throws(() => nextExamStatus("RESULT_RECEIVED", "SEND"), ExamRuleError);
  assert.equal(nextExamStatus("REQUESTED", "RESULT"), "RESULT_RECEIVED");
  assert.equal(nextExamStatus("SENT", "RESULT"), "RESULT_RECEIVED");
  // Un resultado que llega después de revisar vuelve a pedir revisión.
  assert.equal(nextExamStatus("REVIEWED", "RESULT"), "RESULT_RECEIVED");
  assert.equal(nextExamStatus("RESULT_RECEIVED", "REVIEW"), "REVIEWED");
  assert.throws(() => nextExamStatus("SENT", "REVIEW"), ExamRuleError);
  assert.throws(() => nextExamStatus("REVIEWED", "REVIEW"), ExamRuleError);
  assert.equal(nextExamStatus("REQUESTED", "CANCEL"), "CANCELLED");
  assert.throws(() => nextExamStatus("RESULT_RECEIVED", "CANCEL"), ExamRuleError);
  assert.throws(() => nextExamStatus("CANCELLED", "RESULT"), ExamRuleError);
});

test("resultados parciales y valores", () => {
  assert.deepEqual(resultProgress([{ resultedAt: new Date() }, { resultedAt: null }]), { done: 1, total: 2, partial: true, complete: false });
  assert.deepEqual(resultProgress([{ resultedAt: "2026-12-04" }]), { done: 1, total: 1, partial: false, complete: true });
  const values = parseResultValues([
    { name: "Hemoglobina", value: "10,2", unit: "g/dL", range: "12-16", flag: "LOW" },
    { name: "", value: "" },
    { name: "Glicemia", value: "90", flag: "INVENTADO" },
  ]);
  assert.equal(values.length, 2);
  assert.equal(values[1].flag, null);
  assert.equal(hasOutOfRange(values), true);
  assert.equal(hasOutOfRange(values.slice(1)), false);
  assert.throws(() => parseResultValues([{ name: "Glicemia", value: "" }]), ExamRuleError);
  assert.throws(() => parseResultValues([{ name: "", value: "90" }]), ExamRuleError);
  assert.throws(() => parseResultValues("no"), ExamRuleError);
  assert.equal(isPdf(Buffer.from("%PDF-1.7\n")), true);
  assert.equal(isPdf(Buffer.from("<html>")), false);
});

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: {
      clinicId: CENTRO,
      firstName: "Examen",
      lastName: `Prueba ${r}`,
      run: `${r}-K`,
      runNormalized: `${r}KE${Date.now()}`,
      email: `examen.${r}@example.test`,
    },
  });
  patientId = p.id;
});

after(async () => {
  if (dbOk && patientId) {
    const docs = await prisma.patientDocument.findMany({ where: { patientId }, select: { storageKey: true } });
    const orders = await prisma.examOrder.findMany({ where: { patientId }, select: { id: true } });
    await prisma.internalAlert.deleteMany({ where: { referenceType: "exam_order", referenceId: { in: orders.map((o) => o.id) } } }).catch(() => undefined);
    await prisma.examOrder.deleteMany({ where: { patientId } });
    await prisma.storedFile.deleteMany({ where: { clinicId: CENTRO, storageKey: { in: docs.map((d) => d.storageKey) } } });
    await prisma.patientDocument.deleteMany({ where: { patientId } });
    await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
    if (createdLabs.length) await prisma.lab.deleteMany({ where: { id: { in: createdLabs } } });
  }
  await prisma.$disconnect();
  await closeBusForTests?.();
});

test("integración: crear, entregar, resultado parcial con alerta, revisar y anular", async (t) => {
  if (!dbOk || !patientId) return t.skip("sin base de datos");
  const doctor = { userId: DOCTOR, role: "DOCTOR", clinicId: CENTRO };
  const admin = { userId: ADMIN, role: "ADMIN", clinicId: CENTRO };
  const lab = await ExamOrdersService.saveLab(admin, { name: `Lab prueba ${Date.now()}`, email: "lab@example.test" });
  createdLabs.push(lab.id);
  const order = await ExamOrdersService.create(doctor, {
    patientId,
    labId: lab.id,
    indications: "Ayuno de 8 horas",
    items: [{ name: "Hemograma", code: "0301045" }, { name: "Perfil lipídico" }],
  });
  assert.equal(order.status, "REQUESTED");
  assert.ok(order.documentId);
  assert.equal(order.indications, "Ayuno de 8 horas");
  const raw = await prisma.examOrder.findUnique({ where: { id: order.id }, select: { indications: true } });
  assert.notEqual(raw?.indications, "Ayuno de 8 horas", "las indicaciones se guardan cifradas");
  const doc = await prisma.patientDocument.findUnique({ where: { id: order.documentId! }, select: { category: true, clinical: true } });
  assert.equal(doc?.category, "EXAM_ORDER");
  assert.equal(doc?.clinical, true);

  const sent = await ExamOrdersService.send(doctor, { id: order.id, via: ["lab", "hand"] });
  assert.equal(sent.status, "SENT");

  // Sin confirmar el paciente no se adjunta.
  await assert.rejects(
    () => ExamOrdersService.addResult(admin, { id: order.id, patientId: patientId!, confirmPatient: false, values: [{ name: "Hb", value: "14" }] }),
    ExamError,
  );
  // De otro paciente: la orden no se encuentra.
  await assert.rejects(
    () => ExamOrdersService.addResult(admin, { id: order.id, patientId: "otro", confirmPatient: true, values: [{ name: "Hb", value: "14" }] }),
    (e: unknown) => e instanceof ExamError && e.status === 404,
  );
  // Lo que no es PDF se rechaza.
  await assert.rejects(() => ExamOrdersService.addResult(admin, { id: order.id, patientId: patientId!, confirmPatient: true, pdf: Buffer.from("<html>") }), ExamError);

  const partial = await ExamOrdersService.addResult(admin, {
    id: order.id,
    patientId,
    confirmPatient: true,
    itemIds: [order.items[0].id],
    pdf: Buffer.from("%PDF-1.4\n%prueba\n"),
    values: [{ name: "Hemoglobina", value: "10,2", unit: "g/dL", range: "12-16", flag: "LOW" }],
  });
  assert.equal(partial.status, "RESULT_RECEIVED");
  assert.equal(partial.progress.partial, true);
  assert.equal(partial.results[0].outOfRange, true);
  assert.equal(partial.results[0].values[0].value, "10,2");
  const alert = await prisma.internalAlert.findFirst({ where: { referenceType: "exam_order", referenceId: order.id } });
  assert.ok(alert, "el profesional recibe la alerta");

  const reviewed = await ExamOrdersService.review(doctor, { id: order.id, note: "Control en un mes" });
  assert.equal(reviewed.status, "REVIEWED");
  await assert.rejects(() => ExamOrdersService.cancel(doctor, { id: order.id, reason: "Ya no" }), ExamError);

  const other = await ExamOrdersService.create(doctor, { patientId, items: [{ name: "Orina completa" }] });
  const cancelled = await ExamOrdersService.cancel(doctor, { id: other.id, reason: "Duplicada" });
  assert.equal(cancelled.status, "CANCELLED");
});

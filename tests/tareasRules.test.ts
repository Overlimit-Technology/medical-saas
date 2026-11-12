// Sesión 7: reglas automáticas de Tareas contra la base local (necesita `npm run seed:test`, no el servidor).
// Cada prueba crea sus datos, corre la sincronización y los borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { syncTaskRules } from "../src/server/tareas/rules";
import { TareasService } from "../src/server/tareas/TareasService";
import { canSeeTask } from "../src/lib/tasks/visibility";

const CENTRO = "seed_cm_clinic_centro";
const NORTE = "seed_cm_clinic_norte";
const DOCTOR = "seed_cm_usr_doc_general";
const OTRO_DOCTOR = "seed_cm_usr_doc_ortho";
const PACIENTE = "seed_cm_pat_ctro_18";
const PACIENTE_2 = "seed_cm_pat_ctro_14";

const admin = { userId: "seed_env_admin_sede", role: "ADMIN", permissions: [] as string[], isSuperAdmin: false, clinicId: CENTRO };
const secretaria = { userId: "seed_cm_usr_sec_centro", role: "SECRETARY", permissions: ["AGENDA", "PATIENTS", "USERS", "LEADS"] };

const created = { visits: [] as string[], payments: [] as string[], tasks: [] as string[] };
let consentBackup: { id: string; communicationsConsent: boolean | null; communicationsConsentAt: Date | null; email: string | null }[] = [];

before(async () => {
  consentBackup = await prisma.patient.findMany({ where: { id: { in: [PACIENTE, PACIENTE_2] } }, select: { id: true, communicationsConsent: true, communicationsConsentAt: true, email: true } });
  assert.equal(consentBackup.length, 2, "faltan los pacientes del seed (npm run seed:test -- --force)");
});

after(async () => {
  await prisma.task.deleteMany({ where: { OR: [{ id: { in: created.tasks } }, { clinicalVisitId: { in: created.visits } }, { paymentId: { in: created.payments } }] } });
  await prisma.paymentHistory.deleteMany({ where: { id: { in: created.payments } } });
  await prisma.clinicalVisit.deleteMany({ where: { id: { in: created.visits } } });
  await prisma.taskRuleSetting.deleteMany({ where: { clinicId: CENTRO, ruleKey: "PAGO_VENCIDO" } });
  for (const p of consentBackup) {
    await prisma.patient.update({ where: { id: p.id }, data: { communicationsConsent: p.communicationsConsent, communicationsConsentAt: p.communicationsConsentAt, email: p.email } });
  }
});

test("ficha sin cerrar: se crea para el profesional, no se duplica y se cierra sola", async () => {
  const visit = await prisma.clinicalVisit.create({
    data: { clinicId: CENTRO, patientId: PACIENTE, doctorId: DOCTOR, startedAt: new Date(Date.now() - 26 * 3600000) },
  });
  created.visits.push(visit.id);
  await syncTaskRules(CENTRO, { force: true, only: ["FICHA_SIN_CERRAR"] });
  await syncTaskRules(CENTRO, { force: true, only: ["FICHA_SIN_CERRAR"] });
  const tasks = await prisma.task.findMany({ where: { clinicalVisitId: visit.id } });
  assert.equal(tasks.length, 1, "una sola tarea aunque se sincronice dos veces");
  const t = tasks[0];
  assert.equal(t.status, "OPEN");
  assert.equal(t.assignedToUserId, DOCTOR);
  assert.equal(t.origin, "AUTOMATIC");
  // Título sin datos clínicos: solo "Cerrar la ficha del <día> · Nombre I."
  assert.match(t.title, /^Cerrar la ficha del .+ · \S+ [A-ZÁÉÍÓÚÑ]\.$/);
  assert.equal(canSeeTask({ userId: DOCTOR, role: "DOCTOR", permissions: ["CLINICAL_VISITS"] }, t), true);
  assert.equal(canSeeTask({ userId: OTRO_DOCTOR, role: "DOCTOR", permissions: ["CLINICAL_VISITS"] }, t), false);
  assert.equal(canSeeTask(secretaria, t), false);

  // Se resuelve (aquí: la atención desaparece) → se cierra sola.
  await prisma.task.update({ where: { id: t.id }, data: { clinicalVisitId: null } });
  await prisma.clinicalVisit.delete({ where: { id: visit.id } });
  created.visits = created.visits.filter((v) => v !== visit.id);
  created.tasks.push(t.id);
  await syncTaskRules(CENTRO, { force: true, only: ["FICHA_SIN_CERRAR"] });
  const closed = await prisma.task.findUnique({ where: { id: t.id } });
  assert.equal(closed?.status, "DONE");
  assert.equal(closed?.closedReason, "resuelto");
});

test("pago vencido: se crea, respeta la sede y se cierra al cobrar", async () => {
  const pt = await prisma.patientTreatment.findFirst({ where: { patientId: PACIENTE }, select: { id: true } });
  assert.ok(pt, "el paciente del seed debe tener un tratamiento");
  const pay = await prisma.paymentHistory.create({ data: { patientTreatmentId: pt!.id, status: "PENDING", amount: 12345, recordedAt: new Date(Date.now() - 10 * 86400000) } });
  created.payments.push(pay.id);

  await syncTaskRules(NORTE, { force: true, only: ["PAGO_VENCIDO"] });
  assert.equal(await prisma.task.count({ where: { paymentId: pay.id } }), 0, "la sede Norte no crea tareas con pagos de Centro");

  await syncTaskRules(CENTRO, { force: true, only: ["PAGO_VENCIDO"] });
  const t = await prisma.task.findFirst({ where: { paymentId: pay.id } });
  assert.ok(t);
  assert.equal(t!.clinicId, CENTRO);
  assert.equal(t!.requiredPermission, "CAJA");
  assert.equal(canSeeTask({ userId: DOCTOR, role: "DOCTOR", permissions: ["AGENDA", "CLINICAL_VISITS"] }, t!), false);

  await prisma.paymentHistory.update({ where: { id: pay.id }, data: { status: "PAID" } });
  await syncTaskRules(CENTRO, { force: true, only: ["PAGO_VENCIDO"] });
  const after2 = await prisma.task.findUnique({ where: { id: t!.id } });
  assert.equal(after2?.status, "DONE");
  assert.equal(after2?.closedReason, "resuelto");
});

test("apagar una regla cancela sus tareas abiertas y encenderla las reabre; lo cerrado a mano no se reabre", async () => {
  const pt = await prisma.patientTreatment.findFirst({ where: { patientId: PACIENTE }, select: { id: true } });
  const pay = await prisma.paymentHistory.create({ data: { patientTreatmentId: pt!.id, status: "PENDING", amount: 999, recordedAt: new Date(Date.now() - 12 * 86400000) } });
  created.payments.push(pay.id);
  await syncTaskRules(CENTRO, { force: true, only: ["PAGO_VENCIDO"] });
  const t = await prisma.task.findFirst({ where: { paymentId: pay.id } });
  assert.equal(t?.status, "OPEN");

  await TareasService.setRule(admin, "PAGO_VENCIDO", false);
  assert.equal((await prisma.task.findUnique({ where: { id: t!.id } }))?.status, "CANCELLED");
  await TareasService.setRule(admin, "PAGO_VENCIDO", true);
  assert.equal((await prisma.task.findUnique({ where: { id: t!.id } }))?.status, "OPEN");

  await TareasService.update(admin, t!.id, { status: "DONE" });
  await syncTaskRules(CENTRO, { force: true, only: ["PAGO_VENCIDO"] });
  assert.equal((await prisma.task.findUnique({ where: { id: t!.id } }))?.status, "DONE", "lo que alguien cerró a mano se respeta");
  const log = await prisma.auditLog.findFirst({ where: { event: "task.complete", detail: { contains: t!.id } } });
  assert.ok(log, "completar queda en AuditLog");
});

test("tarea por lote: sin consentimiento no se envía, y se revisa otra vez al enviar", async () => {
  await prisma.patient.update({ where: { id: PACIENTE }, data: { communicationsConsent: true, email: "paciente.prueba@seed.medigest.test" } });
  await prisma.patient.update({ where: { id: PACIENTE_2 }, data: { communicationsConsent: null } });
  const batch = await TareasService.createBatch(admin, { title: "Enviar presupuesto", subject: "Presupuesto", message: "Hola {nombre}", patientIds: [PACIENTE, PACIENTE_2] });
  created.tasks.push(batch.id);
  assert.deepEqual(batch.progress, { done: 1, total: 2 }, "el que no dio consentimiento queda omitido");
  const items = await prisma.taskItem.findMany({ where: { taskId: batch.id }, orderBy: { position: "asc" } });
  assert.equal(items[0].status, "PENDING");
  assert.equal(items[1].status, "SKIPPED");
  assert.match(items[1].note ?? "", /consentimiento/i);

  // Retira el consentimiento antes de enviar: no se manda nada.
  await prisma.patient.update({ where: { id: PACIENTE }, data: { communicationsConsent: false } });
  const r = await TareasService.sendBatch(admin, batch.id);
  assert.equal(r.sent, 0);
  assert.equal(r.skipped, 1);
  const done = await prisma.task.findUnique({ where: { id: batch.id } });
  assert.equal(done?.status, "DONE", "sin nada pendiente, la tarea por lote se cierra sola");
});

test("otra sede no puede ver ni tocar la tarea", async () => {
  const t = await TareasService.create(admin, { title: "Tarea solo de Centro" });
  created.tasks.push(t.id);
  const norte = { ...admin, clinicId: NORTE };
  await assert.rejects(() => TareasService.update(norte, t.id, { status: "DONE" }), /no encontrada/);
  const list = await TareasService.list(norte);
  assert.equal(list.tasks.some((x) => x.id === t.id), false);
  await assert.rejects(() => TareasService.create(norte, { title: "x", patientId: PACIENTE }), /no es de esta sede/);
});

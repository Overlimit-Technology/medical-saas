// Quién abre la ficha de quién: quien atiende, o quien elige un motivo (queda registrado y se avisa). Las notas de
// salud mental no se abren ni con motivo. Con base de datos: crea su propia clínica y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.SESSION_SECRET ||= "solo-para-pruebas";
import { CARE_HOURS, CARE_REASONS, mentalHealthArea, reservedArea } from "../src/lib/clinical/careReasons";
import { strFromU8, unzipSync } from "fflate";
import { prisma } from "../src/lib/prisma";
import { CareAccessError, ReservedNoteError, careOf, openWithReason, requireCareAccess, requireCareOfVisit, reservedFor, tellExported } from "../src/server/clinical/CareAccess";
import { ClinicalHistoryService } from "../src/server/clinical/ClinicalHistoryService";
import { buildPatientExport } from "../src/server/patients/PatientDataExport";
import { ClinicalRecordsService } from "../src/server/clinical-records/ClinicalRecordsService";
import { PatientDocumentsService } from "../src/server/documents/PatientDocumentsService";
import { encryptField } from "../src/server/security/fieldCrypto";
import { closeBusForTests } from "../src/server/realtime/bus";

const tag = `acceso${Date.now().toString(36)}`;
type Who = "medica" | "colega" | "jefa" | "psico" | "psico2";
const id = {} as Record<Who | "clinic" | "other" | "box" | "patient" | "medVisit" | "psyVisit", string>;
const as = (who: Who, clinicId = id.clinic) => ({ clinicId, userId: id[who] });

async function user(who: Who, role: "DOCTOR" | "ADMIN", professionId?: string) {
  id[who] = (
    await prisma.user.create({
      data: {
        email: `${who}.${tag}@prueba.test`, role, status: "ACTIVE", permissions: role === "DOCTOR" ? ["CLINICAL_VISITS"] : [],
        profile: { create: { firstName: who, lastName: "Prueba" } },
        clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } },
        ...(role === "DOCTOR" ? { doctorProfile: { create: { isActive: true, professionId, rut: `${who}-${tag}`, rutNormalized: `${who}${tag}` } } } : {}),
      } as never,
    })
  ).id;
}
async function visit(who: Who) {
  const v = await prisma.clinicalVisit.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id[who], closedAt: new Date(), attentionSnapshot: { name: "Sesión de seguimiento" } } as never, select: { id: true } });
  return v.id;
}

before(async () => {
  id.clinic = (await prisma.clinic.create({ data: { name: `Acceso ${tag}`, city: "Prueba" } })).id;
  id.other = (await prisma.clinic.create({ data: { name: `Otra ${tag}`, city: "Prueba" } })).id;
  const psi = await prisma.profession.create({ data: { name: "Psicología", slug: `psicologia-${tag}` } as never });
  await user("medica", "DOCTOR");
  await user("colega", "DOCTOR");
  await user("jefa", "ADMIN");
  await user("psico", "DOCTOR", psi.id);
  await user("psico2", "DOCTOR", psi.id);
  id.patient = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Paciente", lastName: "Prueba", run: tag, runNormalized: tag } as never })).id;
  id.medVisit = await visit("medica");
  id.psyVisit = await visit("psico");
});

after(async () => {
  const w = { where: { clinicId: { in: [id.clinic, id.other] } } };
  await prisma.internalAlertRecipient.deleteMany({ where: { alert: { clinicId: id.clinic } } });
  await prisma.internalAlert.deleteMany(w);
  await prisma.clinicalAccessLog.deleteMany(w);
  await prisma.clinicalVisit.deleteMany(w);
  await prisma.patient.deleteMany(w);
  await prisma.auditLog.deleteMany(w);
  await prisma.user.deleteMany({ where: { email: { endsWith: `.${tag}@prueba.test` } } });
  await prisma.clinic.deleteMany({ where: { id: { in: [id.clinic, id.other] } } });
  await prisma.profession.deleteMany({ where: { slug: { endsWith: tag } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

test("salud mental se reconoce por la profesión o la especialidad, con o sin tildes", () => {
  assert.equal(mentalHealthArea({ profession: { slug: "psicologia", name: "Psicología" } }), "Psicología");
  assert.equal(mentalHealthArea({ specialty: "PSIQUIATRIA infantil" }), "Psiquiatría");
  assert.equal(mentalHealthArea({ profession: { slug: "kinesiologia", name: "Kinesiología" } }), null);
  assert.equal(mentalHealthArea(null), null);
  assert.equal(reservedArea({ attentionSnapshot: { specialty: "psicologia" }, doctor: null }), "Psicología", "si quien la escribió ya no tiene profesión, manda el tipo de atención");
});

test("abre la ficha quien atiende; nadie más, tampoco la administración ni desde otra clínica", async () => {
  await requireCareAccess(as("medica"), id.patient);
  assert.equal((await careOf(as("medica"), id.patient)).via, "care");
  for (const who of ["colega", "jefa"] as const) {
    await assert.rejects(requireCareAccess(as(who), id.patient), (e) => e instanceof CareAccessError && e.status === 403 && e.patientId === id.patient, who);
    await assert.rejects(requireCareOfVisit(as(who), id.medVisit), CareAccessError);
  }
  await assert.rejects(requireCareAccess(as("medica", id.other), id.patient), CareAccessError);
  // Una cita anulada no cuenta como atender.
  id.box = (await prisma.box.create({ data: { clinicId: id.clinic, name: "Box" } as never })).id;
  const at = new Date();
  const cita = await prisma.appointment.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.colega, boxId: id.box, startAt: at, endAt: new Date(at.getTime() + 1_800_000), status: "CANCELLED" } as never });
  assert.equal((await careOf(as("colega"), id.patient)).allowed, false);
  await prisma.appointment.delete({ where: { id: cita.id } });
  await prisma.box.delete({ where: { id: id.box } });
});

test("con un motivo se abre por unas horas, queda registrado y se avisa a quien atiende", async () => {
  await assert.rejects(openWithReason(as("colega", id.other), id.patient, "opinion"), /no encontrado/i);
  const opened = await openWithReason(as("colega"), id.patient, "opinion");
  assert.equal(opened.via, "reason");
  assert.equal(opened.reason, CARE_REASONS[0].label);
  await requireCareAccess(as("colega"), id.patient);
  await requireCareOfVisit(as("colega"), id.medVisit);

  const log = await prisma.auditLog.findFirstOrThrow({ where: { clinicId: id.clinic, action: "record_opened_with_reason" } });
  assert.equal(log.actorId, id.colega);
  const alert = await prisma.internalAlert.findFirstOrThrow({ where: { clinicId: id.clinic }, include: { recipients: true } });
  assert.match(alert.message, /colega Prueba abrió la ficha de Paciente Prueba/);
  assert.ok(alert.recipients.length && !alert.recipients.some((r) => r.userId === id.colega), "se avisa a quien atiende, no a quien abrió");

  // Vencido el plazo, hay que elegir un motivo otra vez.
  await prisma.clinicalAccessLog.updateMany({ where: { clinicId: id.clinic, userId: id.colega, action: "REASON" }, data: { occurredAt: new Date(Date.now() - (CARE_HOURS + 1) * 3_600_000) } });
  assert.equal((await careOf(as("colega"), id.patient)).allowed, false);
});

test("las notas de salud mental las lee quien las escribió o atiende a la persona en salud mental; un motivo no basta", async () => {
  await openWithReason(as("jefa"), id.patient, "review");
  for (const who of ["medica", "jefa"] as const) await assert.rejects(requireCareOfVisit(as(who), id.psyVisit), (e) => e instanceof ReservedNoteError && e.area === "Psicología", who);
  await requireCareOfVisit(as("psico"), id.psyVisit);

  const psyNote = await prisma.clinicalVisit.findUniqueOrThrow({ where: { id: id.psyVisit }, select: { doctorId: true, attentionSnapshot: true, doctor: { select: { doctorProfile: { select: { specialty: true, profession: { select: { slug: true, name: true } } } } } } } });
  assert.equal((await reservedFor(as("psico2"), id.patient))(psyNote), "Psicología", "ser de psicología no alcanza si no la atiende");
  const own = await visit("psico2");
  assert.equal((await reservedFor(as("psico2"), id.patient))(psyNote), null, "ahora también la atiende");
  await prisma.clinicalVisit.delete({ where: { id: own } });

  const seen = await ClinicalHistoryService.signedVisits(id.clinic, id.patient, id.medica);
  const reserved = seen.find((v) => v.id === id.psyVisit);
  assert.equal(reserved?.reserved, "Psicología");
  assert.equal(reserved?.label, "Atención de Psicología", "se ve que existe, no de qué se trató");
  assert.equal(seen.find((v) => v.id === id.medVisit)?.reserved, null);
});

test("los informes y las fichas con preguntas de psicología también quedan reservados; una receta no", async () => {
  const doc = (who: Who, templateType: "REPORT" | "PRESCRIPTION", title: string) =>
    prisma.patientDocument.create({ data: { clinicId: id.clinic, patientId: id.patient, templateType, title, storageKey: `${tag}/${title}`, storageProvider: "local", sizeBytes: 1, createdById: id[who] } });
  const report = await doc("psico", "REPORT", "Informe por duelo");
  const rx = await doc("psico", "PRESCRIPTION", "Receta de sertralina");
  const other = await doc("medica", "REPORT", "Informe de control");
  const template = await prisma.formTemplate.create({ data: { clinicId: id.clinic, name: "Ingreso psicológico", fields: { create: { label: "Motivo", fieldType: "TEXT", position: 1 } } } as never, include: { fields: true } });
  const sheet = await prisma.clinicalRecord.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.psico, templateId: template.id, values: { create: { fieldId: template.fields[0].id, value: "Duelo reciente" } } } });
  try {
    const actor = (who: Who) => ({ userId: id[who], role: who === "jefa" ? "ADMIN" : "DOCTOR", clinical: true });
    const list = async (who: Who) => new Map((await PatientDocumentsService.list(id.clinic, id.patient, actor(who))).map((d) => [d.id, d]));
    for (const who of ["medica", "jefa"] as const) {
      const seen = await list(who);
      assert.equal(seen.get(report.id)?.title, "Informe reservado de Psicología", `${who}: ni el título cuenta de qué se trata`);
      assert.ok(seen.get(report.id)?.reserved);
      assert.equal(seen.get(rx.id)?.title, "Receta de sertralina", "quien atiende necesita saber qué toma");
      assert.equal(seen.get(other.id)?.reserved, null);
      await assert.rejects(PatientDocumentsService.get(id.clinic, id.patient, report.id, actor(who)), (e) => (e as { status?: number }).status === 403, who);

      const [row] = await ClinicalRecordsService.listByPatient(as(who), id.patient);
      assert.equal(row.reserved, "Psicología");
      assert.equal(row.template.name, "Ficha reservada");
      assert.deepEqual(row.values, []);
      await assert.rejects(ClinicalRecordsService.getById(as(who), sheet.id), ReservedNoteError, who);
    }
    assert.equal((await list("psico")).get(report.id)?.title, "Informe por duelo");
    assert.equal((await PatientDocumentsService.get(id.clinic, id.patient, report.id, actor("psico"))).id, report.id);
    assert.equal((await ClinicalRecordsService.getById(as("psico"), sheet.id)).values[0].value, "Duelo reciente");
    const boss = await buildPatientExport({ clinicId: id.clinic, patientId: id.patient, userId: id.jefa, exportedBy: "jefa" });
    assert.doesNotMatch(Object.values(unzipSync(boss.zip)).map((f) => strFromU8(f)).join("\n"), /duelo/i, "la descarga tampoco lo cuenta, ni en el título");
  } finally {
    await prisma.patientDocument.deleteMany({ where: { id: { in: [report.id, rx.id, other.id] } } });
    await prisma.clinicalRecord.delete({ where: { id: sheet.id } });
    await prisma.formTemplate.delete({ where: { id: template.id } });
  }
});

test("la descarga de datos del paciente tampoco entrega las notas de salud mental, pero dice a quién pedírselas", async () => {
  const add = (visitId: string, who: Who, text: string) => prisma.clinicalAddendum.create({ data: { clinicId: id.clinic, patientId: id.patient, visitId, authorId: id[who], text: encryptField(text) } });
  const extra = [await add(id.medVisit, "medica", "Control de presión normal"), await add(id.psyVisit, "psico", "Habló de su separación")];
  // Una ficha con preguntas propias de cada área.
  const template = await prisma.formTemplate.create({ data: { clinicId: id.clinic, name: "Ingreso", fields: { create: { label: "Antecedente relevante", fieldType: "TEXT", position: 1 } } } as never, include: { fields: true } });
  const fill = (who: Who, value: string) =>
    prisma.clinicalRecord.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id[who], templateId: template.id, values: { create: { fieldId: template.fields[0].id, value } } } });
  const sheets = [await fill("medica", "Asma desde la infancia"), await fill("psico", "Duelo reciente")];
  try {
    const read = async (who: Who) => {
      const out = await buildPatientExport({ clinicId: id.clinic, patientId: id.patient, userId: id[who], exportedBy: who });
      const files = Object.fromEntries(Object.entries(unzipSync(out.zip)).map(([name, f]) => [name, strFromU8(f)]));
      return { out, files, all: Object.values(files).join("\n") };
    };
    const boss = await read("jefa");
    assert.match(boss.all, /Control de presión normal/);
    assert.doesNotMatch(boss.all, /separación/, "la nota de psicología no sale descifrada");
    assert.match(boss.files["fichas.json"], /Antecedente relevante[\s\S]*Asma desde la infancia|Asma desde la infancia[\s\S]*Antecedente relevante/, "la ficha va con sus preguntas y respuestas");
    assert.doesNotMatch(boss.all, /Duelo reciente/);
    assert.match(boss.files["LEEME.txt"], /psico Prueba \(Psicología\): 2/);
    const shell = (JSON.parse(boss.files["atenciones.json"]) as Array<Record<string, unknown>>).find((v) => v.id === id.psyVisit);
    assert.deepEqual(Object.keys(shell ?? {}).sort(), ["fecha", "id", "pedirla_a", "reservada"], "de la nota reservada va la fecha y a quién pedirla, nada más");
    assert.ok(shell?.fecha);
    assert.match((await read("psico")).all, /separación/, "quien la escribió sí la recibe completa");

    await prisma.internalAlertRecipient.deleteMany({ where: { alert: { clinicId: id.clinic } } });
    await prisma.internalAlert.deleteMany({ where: { clinicId: id.clinic } });
    await tellExported(as("jefa"), id.patient, "Paciente Prueba", boss.out.reserved.map((r) => r.authorId));
    const alert = await prisma.internalAlert.findFirstOrThrow({ where: { clinicId: id.clinic }, include: { recipients: true } });
    assert.match(alert.message, /jefa Prueba descargó los datos de Paciente Prueba/);
    assert.ok(alert.recipients.some((r) => r.userId === id.psico) && !alert.recipients.some((r) => r.userId === id.jefa));
  } finally {
    await prisma.clinicalAddendum.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    await prisma.clinicalRecord.deleteMany({ where: { id: { in: sheets.map((r) => r.id) } } });
    await prisma.formTemplate.delete({ where: { id: template.id } });
  }
});

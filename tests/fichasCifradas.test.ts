// Fichas con plantilla: lo escrito queda cifrado en la base, se lee igual que antes y lo antiguo en texto plano no se pierde.
// Contra la base local, con una sede propia que se borra al final. Ejecutar: npm run test:fichas-cifradas
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { encryptTemplateRecords } from "../scripts/encrypt-template-records";
import { rotateClinicalKey, ROTATION_TABLES } from "../scripts/rotate-clinical-key";
import { ClinicalRecordsService } from "../src/server/clinical-records/ClinicalRecordsService";
import { ClinicalHistoryService } from "../src/server/clinical/ClinicalHistoryService";
import { buildPatientExport } from "../src/server/patients/PatientDataExport";
import { decryptField, needsReencrypt } from "../src/server/security/fieldCrypto";
import { resetClinicalCryptoCache } from "../src/server/security/clinicalCanary";
import { prisma } from "../src/lib/prisma";

if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Esta prueba solo corre contra una base local (DATABASE_URL).");

const tag = `fichacif-${randomBytes(4).toString("hex")}`;
const TEXT = "Refiere dolor lumbar desde hace 3 semanas";
let clinicId = "", doctorId = "", patientId = "", templateId = "", fieldId = "", recordId = "";
const stored = () => prisma.clinicalRecordValue.findFirstOrThrow({ where: { clinicalRecordId: recordId, fieldId } });
const viewer = () => ({ clinicId, userId: doctorId });

before(async () => {
  clinicId = (await prisma.clinic.create({ data: { name: tag, city: "Santiago" } })).id;
  doctorId = (await prisma.user.create({ data: { email: `${tag}@medigest.test`, passwordHash: "x", role: "DOCTOR", clinicMemberships: { create: { clinicId } } } })).id;
  patientId = (await prisma.patient.create({ data: { clinicId, firstName: "Ana", lastName: "Prueba", run: "11.111.111-1", runNormalized: "111111111" } })).id;
  const t = await prisma.formTemplate.create({ data: { clinicId, name: tag, fields: { create: { label: "Motivo", fieldType: "TEXT", position: 0 } } }, include: { fields: true } });
  templateId = t.id;
  fieldId = t.fields[0].id;
});

after(async () => {
  await prisma.clinicalRecordVersion.deleteMany({ where: { clinicId } });
  await prisma.clinicalRecord.deleteMany({ where: { clinicId } });
  await prisma.formTemplate.deleteMany({ where: { clinicId } });
  await prisma.patient.deleteMany({ where: { clinicId } });
  await prisma.clinic.deleteMany({ where: { id: clinicId } });
  await prisma.user.deleteMany({ where: { id: doctorId } });
  await prisma.$disconnect();
});

test("al crear queda cifrado y se lee igual en todas partes", async () => {
  const item = await ClinicalRecordsService.create(clinicId, doctorId, { templateId, patientId, values: [{ fieldId, value: TEXT }] });
  recordId = item.id;
  assert.equal(item.values[0].value, TEXT);
  const raw = (await stored()).value;
  assert.match(raw, /^enc:v2:/);
  assert.equal(decryptField(raw), TEXT);
  assert.equal((await ClinicalRecordsService.getById(viewer(), recordId)).values[0].value, TEXT);
  assert.equal((await ClinicalRecordsService.listByPatient(viewer(), patientId))[0].values[0].value, TEXT);
});

test("al editar, el historial guarda el antes y el después legibles", async () => {
  const item = await ClinicalRecordsService.update(recordId, clinicId, doctorId, { values: [{ fieldId, value: `${TEXT}, mejor` }] });
  assert.equal(item.values[0].value, `${TEXT}, mejor`);
  assert.match((await stored()).value, /^enc:v2:/);
  const history = JSON.stringify(await ClinicalHistoryService.history(clinicId, patientId, doctorId));
  assert.ok(history.includes(`${TEXT}, mejor`));
  assert.ok(!history.includes("enc:"));
});

test("la descarga de datos del paciente trae el texto, no lo cifrado", async () => {
  const { strFromU8, unzipSync } = await import("fflate");
  const { zip } = await buildPatientExport({ clinicId, patientId, userId: doctorId, exportedBy: tag });
  const all = Object.values(unzipSync(new Uint8Array(zip))).map((f) => strFromU8(f)).join("\n");
  assert.ok(all.includes(`${TEXT}, mejor`));
  assert.ok(!all.includes("enc:v2:"));
});

test("una ficha antigua en texto plano se lee, y el script la cifra sin cambiarla", async () => {
  await prisma.clinicalRecordValue.updateMany({ where: { clinicalRecordId: recordId, fieldId }, data: { value: TEXT } });
  assert.equal((await ClinicalRecordsService.getById(viewer(), recordId)).values[0].value, TEXT);
  assert.deepEqual(await encryptTemplateRecords({ apply: false, clinicId }), { pending: 1, encrypted: 0, skipped: 0 });
  assert.equal((await stored()).value, TEXT, "simular no escribe");
  assert.deepEqual(await encryptTemplateRecords({ apply: true, clinicId }), { pending: 1, encrypted: 1, skipped: 0 });
  assert.equal(decryptField((await stored()).value), TEXT);
  assert.deepEqual(await encryptTemplateRecords({ apply: true, clinicId }), { pending: 0, encrypted: 0, skipped: 0 });
});

test("al cambiar la clave, la ficha se vuelve a cifrar y se lee sin la anterior", async () => {
  const key = process.env.CLINICAL_DATA_KEY, prev = process.env.CLINICAL_DATA_KEY_PREVIOUS;
  try {
    process.env.CLINICAL_DATA_KEY_PREVIOUS = key;
    process.env.CLINICAL_DATA_KEY = randomBytes(32).toString("base64");
    const real = ROTATION_TABLES.find((t) => t.name === "ClinicalRecordValue.value")!;
    // Solo las filas de esta sede: el resto de la base local sigue con su clave.
    const mine = { ...real, page: async (cursor: string | null) => (cursor ? [] : [await stored()]) };
    const { totals } = await rotateClinicalKey({ apply: true, tables: [mine] });
    assert.deepEqual([totals.pending, totals.rotated, totals.unreadable], [1, 1, 0]);
    delete process.env.CLINICAL_DATA_KEY_PREVIOUS;
    const raw = (await stored()).value;
    assert.equal(needsReencrypt(raw), false);
    assert.equal(decryptField(raw), TEXT);
  } finally {
    process.env.CLINICAL_DATA_KEY = key;
    if (prev === undefined) delete process.env.CLINICAL_DATA_KEY_PREVIOUS;
    else process.env.CLINICAL_DATA_KEY_PREVIOUS = prev;
    resetClinicalCryptoCache();
  }
});

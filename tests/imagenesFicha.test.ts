// Imágenes de la ficha: quién escribe la lectura, qué ve el paciente, y quitar con motivo sin borrar. Con base de
// datos: crea su propia clínica y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.SESSION_SECRET ||= "solo-para-pruebas";
process.env.IMAGING_STORAGE = "local";
import { prisma } from "../src/lib/prisma";
import { CareAccessError } from "../src/server/clinical/CareAccess";
import { DicomError } from "../src/server/imaging/DicomService";
import { DicomReviewService } from "../src/server/imaging/DicomReviewService";
import { ImagingReadingService } from "../src/server/imaging/ImagingReadingService";
import { PatientImagingService } from "../src/server/imaging/PatientImagingService";
import { PortalService } from "../src/server/portal/PortalService";
import { buildPatientExport } from "../src/server/patients/PatientDataExport";
import { closeBusForTests } from "../src/server/realtime/bus";
import { strFromU8, unzipSync } from "fflate";

const tag = `img${Date.now().toString(36)}`;
type Who = "medica" | "colega" | "jefa" | "recepcion";
const ROLE = { medica: "DOCTOR", colega: "DOCTOR", jefa: "ADMIN", recepcion: "SECRETARY" } as const;
const id = {} as Record<Who | "clinic" | "patient" | "photo" | "pdf" | "study" | "studyRow" | "report", string>;
const as = (who: Who) => ({ clinicId: id.clinic, userId: id[who], role: ROLE[who], canSeeClinical: who !== "recepcion" });
const thumb = `data:image/jpeg;base64,/9j/${"A".repeat(400)}`;

async function user(who: Who) {
  id[who] = (
    await prisma.user.create({
      data: {
        email: `${who}.${tag}@prueba.test`, role: ROLE[who], status: "ACTIVE", permissions: ROLE[who] === "DOCTOR" ? ["CLINICAL_VISITS", "PATIENTS"] : ["PATIENTS"],
        profile: { create: { firstName: who, lastName: "Prueba" } },
        clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } },
        ...(ROLE[who] === "DOCTOR" ? { doctorProfile: { create: { isActive: true, rut: `${who}-${tag}`, rutNormalized: `${who}${tag}` } } } : {}),
      } as never,
    })
  ).id;
}
const row = (data: Record<string, unknown>) =>
  prisma.patientImaging.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorName: "Recepción", status: "pendiente", uploadedById: id.recepcion, ...data } as never, select: { id: true } }).then((r) => r.id);

before(async () => {
  id.clinic = (await prisma.clinic.create({ data: { name: `Imagenes ${tag}`, city: "Prueba" } })).id;
  for (const who of ["medica", "colega", "jefa", "recepcion"] as const) await user(who);
  id.patient = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Paciente", lastName: "Prueba", run: tag, runNormalized: tag } as never })).id;
  await prisma.clinicalVisit.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id.medica, closedAt: new Date() } as never });
  id.photo = await row({ studyName: "Rostro de frente", kind: "PHOTO", zone: "Rostro de frente", observation: "Nota solo para el equipo", storageKey: `${tag}/foto`, storageProvider: "local", mimeType: "image/jpeg" });
  id.pdf = await row({ studyName: "Hemograma", kind: "EXAM_PDF", storageKey: `${tag}/pdf`, storageProvider: "local", mimeType: "application/pdf" });
  id.study = (
    await prisma.imagingStudy.create({
      data: {
        clinicId: id.clinic, patientId: id.patient, uploadedById: id.recepcion, studyInstanceUid: `1.2.${Date.now()}`, modalities: ["CR"], description: "RODILLA", status: "READY", source: "FOLDER",
        series: { create: { seriesInstanceUid: `1.2.${Date.now()}.1`, modality: "CR", seriesNumber: 1 } },
      } as never,
      select: { id: true },
    })
  ).id;
  id.studyRow = await row({ studyName: "RODILLA", kind: "DICOM", imagingStudyId: id.study });
  id.report = await row({ studyName: "Informe de rodilla", kind: "EXAM_PDF", reportOfStudyId: id.study, storageKey: `${tag}/informe`, storageProvider: "local", mimeType: "application/pdf" });
});

after(async () => {
  const w = { where: { clinicId: id.clinic } };
  await prisma.imagingReading.deleteMany(w);
  await prisma.patientImaging.deleteMany(w);
  await prisma.imagingSeries.deleteMany({ where: { studyId: id.study } });
  await prisma.imagingStudy.deleteMany(w);
  await prisma.internalAlertRecipient.deleteMany({ where: { alert: { clinicId: id.clinic } } });
  await prisma.internalAlert.deleteMany(w);
  await prisma.clinicalAccessLog.deleteMany(w);
  await prisma.clinicalVisit.deleteMany(w);
  await prisma.patient.deleteMany(w);
  await prisma.auditLog.deleteMany(w);
  await prisma.user.deleteMany({ where: { email: { endsWith: `.${tag}@prueba.test` } } });
  await prisma.clinic.deleteMany({ where: { id: id.clinic } });
  await closeBusForTests();
  await prisma.$disconnect();
});

const portalSees = async () => (await PortalService.documents({ clinic: { clinicId: id.clinic, slug: "x" }, patient: { id: id.patient } } as never)).map((d) => d.studyName);

test("la lectura la escribe quien atiende, queda cifrada y cada cambio es otra versión", async () => {
  const first = await ImagingReadingService.add(as("medica"), id.studyRow, "Sin lesiones óseas.", id.patient);
  await ImagingReadingService.add(as("medica"), id.studyRow, "Sin lesiones óseas.", id.patient); // doble clic
  await ImagingReadingService.add(as("medica"), id.studyRow, "Sin lesiones óseas. Se sugiere control.", id.patient);
  const all = await ImagingReadingService.list(as("medica"), id.studyRow, id.patient);
  assert.deepEqual(all.map((r) => r.text), ["Sin lesiones óseas. Se sugiere control.", "Sin lesiones óseas."]);
  assert.equal(all[1].id, first.id, "el doble clic no agrega otra");
  assert.equal((await ImagingReadingService.latest(id.clinic, [id.studyRow])).get(id.studyRow)?.text, all[0].text);
  const raw = await prisma.imagingReading.findMany({ where: { clinicId: id.clinic }, select: { text: true } });
  assert.ok(raw.every((r) => !r.text.includes("óseas")), "en la base no se lee");
  assert.equal((await prisma.patientImaging.findUniqueOrThrow({ where: { id: id.studyRow } })).status, "completado");

  await assert.rejects(ImagingReadingService.add(as("colega"), id.studyRow, "No la atiendo", id.patient), CareAccessError);
  await assert.rejects(ImagingReadingService.add(as("medica"), id.studyRow, " ", id.patient), (e) => e instanceof DicomError && e.code === "READING_EMPTY");
  await assert.rejects(ImagingReadingService.add(as("medica"), id.studyRow, "De otra ficha", "otro"), (e) => e instanceof DicomError && e.status === 404);
});

test("el paciente ve solo lo que se le muestra, y nunca la nota del equipo", async () => {
  assert.deepEqual(await portalSees(), [], "de partida, nada");
  await assert.rejects(PatientImagingService.share(as("recepcion"), id.patient, id.photo, true), (e) => e instanceof DicomError && e.status === 403);
  await assert.rejects(PatientImagingService.share(as("colega"), id.patient, id.photo, true), CareAccessError);
  assert.deepEqual(await PatientImagingService.share(as("medica"), id.patient, id.photo, true), { shared: true });
  const docs = await PortalService.documents({ clinic: { clinicId: id.clinic, slug: "x" }, patient: { id: id.patient } } as never);
  assert.deepEqual(docs.map((d) => d.studyName), ["Rostro de frente"]);
  assert.ok(!JSON.stringify(docs).includes("Nota solo para el equipo"));
  await PatientImagingService.share(as("medica"), id.patient, id.photo, false);
  assert.deepEqual(await portalSees(), []);
});

test("el informe del CD se muestra y se esconde junto con su estudio", async () => {
  await PatientImagingService.share(as("medica"), id.patient, id.studyRow, true);
  assert.deepEqual(await portalSees(), ["Informe de rodilla"]);
  await PatientImagingService.share(as("medica"), id.patient, id.studyRow, false);
  assert.deepEqual(await portalSees(), []);
});

test("quita quien la subió o quien atiende; no se borra, deja de verse en todas partes y se puede deshacer", async () => {
  await assert.rejects(PatientImagingService.remove(as("colega"), id.patient, id.photo, "Está repetida"), CareAccessError);
  await PatientImagingService.share(as("medica"), id.patient, id.photo, true);
  await PatientImagingService.remove(as("recepcion"), id.patient, id.photo, "Se subió por error");
  assert.deepEqual(await portalSees(), [], "tampoco la ve el paciente");
  await assert.rejects(ImagingReadingService.list(as("medica"), id.photo, id.patient), (e) => e instanceof DicomError && e.status === 404);
  await assert.rejects(PatientImagingService.remove(as("recepcion"), id.patient, id.photo, "Se subió por error"), (e) => e instanceof DicomError && e.status === 404, "dos veces no");
  const kept = await prisma.patientImaging.findUniqueOrThrow({ where: { id: id.photo } });
  assert.equal(kept.removedReason, "Se subió por error");
  assert.ok(kept.storageKey, "el archivo sigue guardado");

  await assert.rejects(PatientImagingService.restore(as("medica"), id.patient, id.photo), (e) => e instanceof DicomError && e.status === 403, "la devuelve quien la quitó");
  await PatientImagingService.restore(as("recepcion"), id.patient, id.photo);
  assert.equal((await ImagingReadingService.list(as("medica"), id.photo, id.patient)).length, 0);
  assert.deepEqual(await portalSees(), [], "al volver, no se muestra sola");
  const trail = await prisma.auditLog.findMany({ where: { clinicId: id.clinic, action: { in: ["imaging_removed", "imaging_restored"] } }, select: { action: true } });
  assert.deepEqual(trail.map((t) => t.action).sort(), ["imaging_removed", "imaging_restored"]);
});

test("un estudio quitado libera su número para subirlo en la ficha correcta, y se lleva su informe", async () => {
  const uid = (await prisma.imagingStudy.findUniqueOrThrow({ where: { id: id.study } })).studyInstanceUid;
  await PatientImagingService.remove(as("medica"), id.patient, id.studyRow, "Es de otra persona");
  assert.ok((await prisma.patientImaging.findUniqueOrThrow({ where: { id: id.report } })).removedAt, "el informe también");
  await assert.rejects(DicomReviewService.share(as("medica"), id.study, true), DicomError);
  const again = await prisma.imagingStudy.create({ data: { clinicId: id.clinic, patientId: id.patient, uploadedById: id.medica, studyInstanceUid: uid, modalities: ["CR"], status: "READY", source: "FOLDER" } as never, select: { id: true } });
  await assert.rejects(PatientImagingService.restore(as("jefa"), id.patient, id.studyRow), (e) => e instanceof DicomError && e.code === "DICOM_ALREADY_BACK");
  await prisma.imagingStudy.delete({ where: { id: again.id } });
  await PatientImagingService.restore(as("medica"), id.patient, id.studyRow);
  const back = await prisma.imagingStudy.findUniqueOrThrow({ where: { id: id.study } });
  assert.equal(back.studyInstanceUid, uid);
  assert.equal(back.deletedAt, null);
  assert.equal((await prisma.patientImaging.findUniqueOrThrow({ where: { id: id.report } })).removedAt, null, "vuelve con su informe");
});

test("la miniatura la guarda quien subió el estudio, una sola vez, y solo si es un JPG", async () => {
  const series = await prisma.imagingSeries.findFirstOrThrow({ where: { studyId: id.study } });
  assert.deepEqual(await ImagingReadingService.saveSeriesThumbs(as("recepcion"), id.study, [{ seriesId: series.id, image: "data:image/png;base64,AAAA" }]), { saved: 0 });
  assert.deepEqual(await ImagingReadingService.saveSeriesThumbs(as("recepcion"), id.study, [{ seriesUid: series.seriesInstanceUid, image: thumb }]), { saved: 1 });
  assert.deepEqual(await ImagingReadingService.saveSeriesThumbs(as("medica"), id.study, [{ seriesId: series.id, image: thumb }]), { saved: 0 }, "no reemplaza");
  await assert.rejects(ImagingReadingService.saveSeriesThumbs(as("colega"), id.study, [{ seriesId: series.id, image: thumb }]), CareAccessError);
  const thumbs = await ImagingReadingService.thumbs(id.clinic, id.patient, [id.studyRow, id.photo]);
  assert.deepEqual(Object.keys(thumbs), [id.studyRow]);
  assert.equal(thumbs[id.studyRow], thumb);
});

test("lo quitado no sale en la copia de datos de la persona", async () => {
  await PatientImagingService.remove(as("medica"), id.patient, id.pdf, "Está repetida");
  const { zip } = await buildPatientExport({ clinicId: id.clinic, patientId: id.patient, userId: id.medica, exportedBy: "medica" });
  const all = Object.entries(unzipSync(zip)).map(([n, b]) => (/\.(csv|json|txt|html)$/.test(n) ? strFromU8(b) : n)).join("\n");
  assert.ok(!all.includes("Hemograma"));
  assert.ok(all.includes("Rostro de frente"));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { crImage, ctSeries, emptyDicomdir, newUid } from "../scripts/dicom/phantom";
import { DICOMDIR_SOP_CLASS, dicomDateToIso, dicomNameToDisplay, hasDicmPreamble, isDicomUid, isViewableSopClass, parseDicomHeader } from "@/lib/imaging/dicomHeader";
import { MATCH_SUGGEST, MATCH_WARN, normalizeNameTokens, scorePatientMatch } from "@/lib/imaging/dicomMatch";
import { safeZipPath } from "@/lib/imaging/dicomPaths";
import { dicomStorageKey } from "@/server/imaging/dicomStorage";

const patient = { name: "GONZÁLEZ^MARÍA JOSÉ", id: "11.111.111-1", otherIds: [], birthDate: "19800101", sex: "F" };
const ficha = { run: "11111111-1", firstName: "María José", lastName: "González", secondLastName: null, birthDate: "1980-01-01T00:00:00.000Z", gender: "Femenino" };

test("lee el encabezado de una TC sintética sin cargar los píxeles", () => {
  const studyUid = newUid();
  const { files, seriesUid } = ctSeries({ patient, studyUid, slices: 3, size: 64 });
  const bytes = files[1].bytes;
  assert.ok(hasDicmPreamble(bytes));
  const h = parseDicomHeader(bytes);
  assert.ok(h);
  assert.equal(h.studyInstanceUid, studyUid);
  assert.equal(h.seriesInstanceUid, seriesUid);
  assert.equal(h.sopInstanceUid, files[1].sopInstanceUid);
  assert.equal(h.modality, "CT");
  assert.equal(h.instanceNumber, 2);
  assert.equal(h.rows, 64);
  assert.equal(h.columns, 64);
  assert.equal(h.transferSyntaxUid, "1.2.840.10008.1.2.1");
  assert.equal(h.patient.name, "GONZÁLEZ^MARÍA JOSÉ");
  assert.equal(h.patient.birthDate, "19800101");
  assert.ok(isViewableSopClass(h.sopClassUid));
});

test("lee la imagen completa cuando se pide y detecta los píxeles", () => {
  const { file } = crImage({ patient, studyUid: newUid(), size: 32 });
  const h = parseDicomHeader(file.bytes, { untilPixelData: false });
  assert.ok(h?.hasPixelData);
  assert.equal(h?.modality, "CR");
});

test("rechaza lo que no es DICOM y marca el DICOMDIR como no visible", () => {
  assert.equal(parseDicomHeader(new TextEncoder().encode("%PDF-1.4 hola")), null);
  assert.equal(parseDicomHeader(new Uint8Array(10)), null);
  const dir = parseDicomHeader(emptyDicomdir());
  assert.equal(dir?.sopClassUid, DICOMDIR_SOP_CLASS);
  assert.equal(isViewableSopClass(dir?.sopClassUid), false);
  assert.equal(isViewableSopClass("1.2.840.10008.5.1.4.1.1.104.1"), false);
  assert.equal(isViewableSopClass("1.2.840.10008.5.1.4.1.1.4"), true);
});

test("fechas, nombres y UIDs DICOM", () => {
  assert.equal(dicomDateToIso("19800101"), "1980-01-01");
  assert.equal(dicomDateToIso("19800231"), null);
  assert.equal(dicomDateToIso(""), null);
  assert.equal(dicomNameToDisplay("GONZALEZ^MARIA^JOSE"), "MARIA JOSE GONZALEZ");
  assert.ok(isDicomUid("1.2.840.10008.5.1.4.1.1.2"));
  assert.ok(!isDicomUid("1.2.abc"));
  assert.ok(!isDicomUid("../../etc"));
  assert.deepEqual(normalizeNameTokens("GONZÁLEZ^MARÍA JOSÉ"), ["gonzalez", "maria", "jose"]);
});

test("puntaje: RUT, nombre, nacimiento y sexo coinciden → se sugiere asociar", () => {
  const m = scorePatientMatch(patient, ficha);
  assert.equal(m.score, 100);
  assert.equal(m.level, "ok");
  assert.ok(m.score >= MATCH_SUGGEST);
});

test("puntaje: sin RUT pero con nombre y nacimiento → aviso, no bloqueo", () => {
  const m = scorePatientMatch({ ...patient, id: "HOSP-99812" }, ficha);
  assert.equal(m.rut, "absent");
  assert.equal(m.score, 60);
  assert.equal(m.level, "warn");
});

test("puntaje: otro RUT válido bloquea aunque el nombre coincida", () => {
  const m = scorePatientMatch({ ...patient, id: "22222222-2" }, ficha);
  assert.equal(m.rut, "mismatch");
  assert.ok(m.score < MATCH_WARN);
  assert.equal(m.level, "block");
});

test("puntaje: RUT desde OtherPatientIDs y nombre en otro orden", () => {
  const m = scorePatientMatch({ name: "MARIA JOSE GONZALEZ", id: "X1", otherIds: ["111111111"], birthDate: null, sex: null }, ficha);
  assert.equal(m.rut, "match");
  assert.equal(m.name, "full");
  assert.equal(m.score, 70);
});

test("puntaje: otra persona → bloqueo", () => {
  const m = scorePatientMatch({ name: "PEREZ^JUAN", id: null, otherIds: [], birthDate: "19700505", sex: "M" }, ficha);
  assert.equal(m.level, "block");
  assert.equal(m.score, 0);
});

test("claves de almacenamiento: sin UIDs a la vista y dentro de la carpeta del paciente", () => {
  const key = dicomStorageKey({ clinicId: "c1", patientId: "p1", studyUid: "1.2.3", seriesUid: "1.2.3.4", sopUid: "1.2.3.4.5" });
  assert.match(key, /^clinics\/c1\/patients\/p1\/studies\/[a-f0-9]{24}\/[a-f0-9]{24}\/[a-f0-9]{24}$/);
  assert.equal(key, dicomStorageKey({ clinicId: "c1", patientId: "p1", studyUid: "1.2.3", seriesUid: "1.2.3.4", sopUid: "1.2.3.4.5" }));
  assert.throws(() => dicomStorageKey({ clinicId: "c/1", patientId: "p1", studyUid: "1.2", seriesUid: "1.2", sopUid: "1.2" }));
});

test("rutas de ZIP: sin «..», sin rutas absolutas y sin visores del CD", () => {
  assert.equal(safeZipPath("ESTUDIO/DICOM/IM1"), "ESTUDIO/DICOM/IM1");
  assert.equal(safeZipPath("../../etc/passwd"), null);
  assert.equal(safeZipPath("/abs/IM1"), null);
  assert.equal(safeZipPath("C:\\Windows\\x"), null);
  assert.equal(safeZipPath("VIEWER/viewer.exe"), null);
  assert.equal(safeZipPath("AUTORUN.INF"), null);
  assert.equal(safeZipPath("__MACOSX/._IM1"), null);
  assert.equal(safeZipPath("ESTUDIO/"), null);
});

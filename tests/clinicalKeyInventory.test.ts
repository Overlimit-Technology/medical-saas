// Toda columna que se guarda cifrada tiene que estar en la rotación de la clave: si falta, al retirar la clave anterior
// queda ilegible para siempre. Sin base de datos.
// Si esta prueba falla porque agregaste un `encryptField`: suma la columna a ROTATION_TABLES y anótala aquí.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROTATION_TABLES } from "../scripts/rotate-clinical-key";

const INVENTORY: Record<string, { calls: number; columns: string[] }> = {
  "src/app/api/chat-meta/conversations/[id]/scheduled/route.ts": { calls: 1, columns: ["CrmScheduledMessage.text"] },
  "src/app/api/patients/[id]/imaging/route.ts": { calls: 1, columns: ["PatientImaging.thumbnail"] },
  "src/server/chat/GroupChatService.ts": { calls: 4, columns: ["TeamChatGroupMessage.textEnc"] },
  "src/server/clinical/ClinicalHistoryService.ts": { calls: 1, columns: ["ClinicalAddendum.text"] },
  "src/server/clinical/ClinicalVersions.ts": { calls: 2, columns: ["ClinicalRecordVersion.diff"] },
  "src/server/clinical/patientBackground.ts": { calls: 1, columns: ["PatientBackground.data"] },
  "src/server/clinical-records/ClinicalRecordsService.ts": { calls: 1, columns: ["ClinicalRecordValue.value"] },
  "src/server/consents/ConsentRequestService.ts": { calls: 1, columns: ["PatientConsent.signature"] },
  "src/server/consultations/ConsultationsService.ts": { calls: 4, columns: ["ClinicalVisit.closureDraft", "ClinicalVisit.signedCopy", "Observation.valueString"] },
  "src/server/exams/ExamOrdersService.ts": { calls: 2, columns: ["ExamOrder.indications", "ExamOrder.reviewNote", "ExamResult.values", "ExamResult.notes"] },
  "src/server/imaging/DicomReviewService.ts": { calls: 1, columns: ["ImagingAnnotation.data"] },
  "src/server/imaging/DicomService.ts": { calls: 1, columns: ["ImagingStudy.dicomPatientEnc"] },
  "src/server/imaging/ImagingReadingService.ts": { calls: 2, columns: ["ImagingReading.text", "ImagingSeries.thumbnail"] },
  "src/server/prescriptions/PrescriptionsService.ts": { calls: 1, columns: ["Prescription.items", "Prescription.notes"] },
  "src/server/quality/AdverseEventsService.ts": { calls: 2, columns: ["AdverseEvent.description", "AdverseEvent.immediateActions", "AdverseEvent.analysis", "AdverseEvent.correctiveActions"] },
};
/** El cifrado mismo y su registro de control, que la rotación actualiza al final. */
const OWN = new Set(["src/server/security/fieldCrypto.ts", "src/server/security/clinicalCanary.ts"]);

function* sources(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) yield* sources(p);
    else if (/\.tsx?$/.test(e.name)) yield p;
  }
}

test("cada lugar que cifra datos está anotado con su columna", () => {
  const found: Record<string, number> = {};
  for (const file of sources("src")) {
    if (OWN.has(file)) continue;
    const calls = readFileSync(file, "utf8").match(/\bencryptField\(/g)?.length ?? 0;
    if (calls) found[file] = calls;
  }
  assert.deepEqual(found, Object.fromEntries(Object.entries(INVENTORY).map(([f, v]) => [f, v.calls])));
});

test("la rotación de la clave cubre todas las columnas cifradas, sin repetir", () => {
  const rotated = ROTATION_TABLES.map((t) => t.name);
  assert.equal(new Set(rotated).size, rotated.length);
  assert.deepEqual([...rotated].sort(), Object.values(INVENTORY).flatMap((v) => v.columns).sort());
});

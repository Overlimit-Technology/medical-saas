-- PA03 · Historial de cambios de la ficha (diferencias cifradas), anexos a atenciones cerradas y adjuntos por
-- atención. Aditiva. Sin claves foráneas: los registros clínicos se conservan aunque cambie lo que referencian.
CREATE TABLE IF NOT EXISTS "ClinicalRecordVersion" (
  "id"            TEXT NOT NULL,
  "clinicId"      TEXT NOT NULL,
  "patientId"     TEXT NOT NULL,
  "recordType"    TEXT NOT NULL,
  "recordId"      TEXT NOT NULL,
  "version"       INTEGER NOT NULL,
  "authorId"      TEXT,
  "changedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "diff"          TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalRecordVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClinicalRecordVersion_recordType_recordId_version_key" ON "ClinicalRecordVersion"("recordType", "recordId", "version");
CREATE INDEX IF NOT EXISTS "ClinicalRecordVersion_clinicId_patientId_createdAt_idx" ON "ClinicalRecordVersion"("clinicId", "patientId", "createdAt");

CREATE TABLE IF NOT EXISTS "ClinicalAddendum" (
  "id"        TEXT NOT NULL,
  "clinicId"  TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "visitId"   TEXT NOT NULL,
  "authorId"  TEXT NOT NULL,
  "text"      TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalAddendum_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ClinicalAddendum_visitId_createdAt_idx" ON "ClinicalAddendum"("visitId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClinicalAddendum_clinicId_patientId_idx" ON "ClinicalAddendum"("clinicId", "patientId");

CREATE TABLE IF NOT EXISTS "ClinicalAttachment" (
  "id"              TEXT NOT NULL,
  "clinicId"        TEXT NOT NULL,
  "patientId"       TEXT NOT NULL,
  "visitId"         TEXT NOT NULL,
  "name"            TEXT NOT NULL,
  "mimeType"        TEXT NOT NULL,
  "sizeBytes"       INTEGER NOT NULL,
  "storageKey"      TEXT NOT NULL,
  "storageProvider" TEXT NOT NULL,
  "uploadedById"    TEXT NOT NULL,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt"       TIMESTAMP(3),
  CONSTRAINT "ClinicalAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ClinicalAttachment_visitId_createdAt_idx" ON "ClinicalAttachment"("visitId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClinicalAttachment_clinicId_patientId_idx" ON "ClinicalAttachment"("clinicId", "patientId");

-- PA18 · Visor DICOM completo: mediciones y anotaciones guardadas, imágenes clave y compartir con el paciente.
-- Solo aditiva e idempotente (la base es compartida con producción).

ALTER TABLE "ImagingStudy" ADD COLUMN IF NOT EXISTS "portalSharedAt" TIMESTAMP(3);
ALTER TABLE "ImagingStudy" ADD COLUMN IF NOT EXISTS "portalSharedById" TEXT;

CREATE TABLE IF NOT EXISTS "ImagingAnnotation" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "frame" INTEGER NOT NULL DEFAULT 0,
    "uid" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ImagingAnnotation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ImagingAnnotation_studyId_uid_key" ON "ImagingAnnotation"("studyId", "uid");
CREATE INDEX IF NOT EXISTS "ImagingAnnotation_clinicId_studyId_idx" ON "ImagingAnnotation"("clinicId", "studyId");

CREATE TABLE IF NOT EXISTS "ImagingKeyImage" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "frame" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImagingKeyImage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ImagingKeyImage_studyId_instanceId_frame_key" ON "ImagingKeyImage"("studyId", "instanceId", "frame");
CREATE INDEX IF NOT EXISTS "ImagingKeyImage_clinicId_studyId_idx" ON "ImagingKeyImage"("clinicId", "studyId");

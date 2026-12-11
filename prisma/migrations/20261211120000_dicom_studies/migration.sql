-- AlterTable
ALTER TABLE "PatientImaging" ADD COLUMN     "imagingStudyId" TEXT;

-- CreateTable
CREATE TABLE "ImagingStudy" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "clinicalVisitId" TEXT,
    "studyInstanceUid" TEXT NOT NULL,
    "accessionNumber" TEXT,
    "modalities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT,
    "studyDate" TIMESTAMP(3),
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UPLOADING',
    "seriesCount" INTEGER NOT NULL DEFAULT 0,
    "instanceCount" INTEGER NOT NULL DEFAULT 0,
    "sizeBytes" BIGINT NOT NULL DEFAULT 0,
    "dicomPatientEnc" TEXT,
    "institution" TEXT,
    "matchScore" INTEGER,
    "matchConfirmedById" TEXT,
    "matchConfirmedAt" TIMESTAMP(3),
    "matchOverrideReason" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ImagingStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImagingSeries" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "seriesInstanceUid" TEXT NOT NULL,
    "modality" TEXT,
    "description" TEXT,
    "bodyPart" TEXT,
    "seriesNumber" INTEGER,
    "instanceCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImagingSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImagingInstance" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "sopInstanceUid" TEXT NOT NULL,
    "sopClassUid" TEXT,
    "transferSyntaxUid" TEXT,
    "instanceNumber" INTEGER,
    "rows" INTEGER,
    "columns" INTEGER,
    "frames" INTEGER NOT NULL DEFAULT 1,
    "storageKey" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImagingInstance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImagingStudy_clinicId_patientId_studyDate_idx" ON "ImagingStudy"("clinicId", "patientId", "studyDate");

-- CreateIndex
CREATE UNIQUE INDEX "ImagingStudy_clinicId_studyInstanceUid_key" ON "ImagingStudy"("clinicId", "studyInstanceUid");

-- CreateIndex
CREATE UNIQUE INDEX "ImagingSeries_studyId_seriesInstanceUid_key" ON "ImagingSeries"("studyId", "seriesInstanceUid");

-- CreateIndex
CREATE INDEX "ImagingInstance_seriesId_instanceNumber_idx" ON "ImagingInstance"("seriesId", "instanceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ImagingInstance_seriesId_sopInstanceUid_key" ON "ImagingInstance"("seriesId", "sopInstanceUid");

-- CreateIndex
CREATE UNIQUE INDEX "PatientImaging_imagingStudyId_key" ON "PatientImaging"("imagingStudyId");

-- AddForeignKey
ALTER TABLE "ImagingSeries" ADD CONSTRAINT "ImagingSeries_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "ImagingStudy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImagingInstance" ADD CONSTRAINT "ImagingInstance_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ImagingSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;


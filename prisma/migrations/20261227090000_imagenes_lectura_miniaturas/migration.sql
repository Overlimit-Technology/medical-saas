-- Imágenes de la ficha: miniaturas, lectura escrita por el profesional e informe que venía en el CD.
-- Solo agrega: tres columnas que parten vacías y una tabla nueva.
ALTER TABLE "ImagingSeries" ADD COLUMN "thumbnail" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN "thumbnail" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN "reportOfStudyId" TEXT;

CREATE TABLE "ImagingReading" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientImagingId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImagingReading_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ImagingReading_clinicId_patientImagingId_createdAt_idx" ON "ImagingReading"("clinicId", "patientImagingId", "createdAt");
CREATE INDEX "PatientImaging_reportOfStudyId_idx" ON "PatientImaging"("reportOfStudyId");

ALTER TABLE "ImagingReading" ADD CONSTRAINT "ImagingReading_patientImagingId_fkey" FOREIGN KEY ("patientImagingId") REFERENCES "PatientImaging"("id") ON DELETE CASCADE ON UPDATE CASCADE;

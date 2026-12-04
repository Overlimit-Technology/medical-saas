-- PA14 · Tipo de estudio, zona y vínculos (plan de tratamiento, cita, atención) de cada archivo de imagenología.
-- Aditiva. Los estudios existentes quedan como «Radiografía o imagen», salvo los PDF («Examen en PDF»).
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'XRAY';
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "zone" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "treatmentPlanId" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "appointmentId" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "clinicalVisitId" TEXT;
UPDATE "PatientImaging" SET "kind" = 'EXAM_PDF' WHERE "mimeType" = 'application/pdf' AND "kind" = 'XRAY';
CREATE INDEX IF NOT EXISTS "PatientImaging_clinicId_patientId_kind_zone_idx" ON "PatientImaging"("clinicId", "patientId", "kind", "zone");

-- PA14: imagenología en almacenamiento privado (aditiva).
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "storageKey" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "storageProvider" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "mimeType" TEXT;
ALTER TABLE "PatientImaging" ADD COLUMN IF NOT EXISTS "sizeBytes" INTEGER;

-- PS04 · Almacenamiento por plan: registro de cada archivo guardado (con reserva atómica antes de subir) y el tope
-- de la sede. Aditiva.
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "storageLimitBytes" BIGINT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "storageAlertLevel" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "StoredFile" (
  "id"              TEXT NOT NULL,
  "clinicId"        TEXT NOT NULL,
  "patientId"       TEXT,
  "category"        TEXT NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'RESERVED',
  "sizeBytes"       BIGINT NOT NULL,
  "storageKey"      TEXT,
  "storageProvider" TEXT,
  "mimeType"        TEXT,
  "ownerType"       TEXT,
  "ownerId"         TEXT,
  "uploadedById"    TEXT,
  "reservedUntil"   TIMESTAMP(3),
  "committedAt"     TIMESTAMP(3),
  "deletedAt"       TIMESTAMP(3),
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StoredFile_clinicId_status_idx" ON "StoredFile"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "StoredFile_clinicId_category_idx" ON "StoredFile"("clinicId", "category");
CREATE INDEX IF NOT EXISTS "StoredFile_ownerType_ownerId_idx" ON "StoredFile"("ownerType", "ownerId");
CREATE INDEX IF NOT EXISTS "StoredFile_storageKey_idx" ON "StoredFile"("storageKey");
DO $$ BEGIN
  ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

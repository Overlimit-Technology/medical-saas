-- 4.1 · Vademécum (ISP) y receta estructurada. Migración ADITIVA y re-ejecutable.

CREATE TABLE IF NOT EXISTS "Medication" (
    "id" TEXT NOT NULL,
    "ispRegistry" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "activeIngredient" TEXT NOT NULL,
    "form" TEXT,
    "strength" TEXT,
    "saleCondition" TEXT NOT NULL DEFAULT 'DESCONOCIDA',
    "holder" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "searchText" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Medication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Medication_ispRegistry_key" ON "Medication"("ispRegistry");
CREATE INDEX IF NOT EXISTS "Medication_active_idx" ON "Medication"("active");

-- Búsqueda por partes del nombre (autocompletado): índice trigram si la extensión está disponible.
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS "Medication_searchText_trgm_idx" ON "Medication" USING gin ("searchText" gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm no disponible: la búsqueda del vademécum funciona igual, sin índice.';
END $$;

CREATE TABLE IF NOT EXISTS "MedicationCatalogImport" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceDate" TIMESTAMP(3),
    "rows" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "deactivated" INTEGER NOT NULL DEFAULT 0,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicationCatalogImport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Prescription" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "doctorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "number" INTEGER,
    "items" TEXT NOT NULL,
    "generalIndications" TEXT,
    "documentId" TEXT,
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Prescription_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Prescription_clinicId_patientId_createdAt_idx" ON "Prescription"("clinicId", "patientId", "createdAt");
CREATE INDEX IF NOT EXISTS "Prescription_clinicId_appointmentId_doctorId_status_idx" ON "Prescription"("clinicId", "appointmentId", "doctorId", "status");

CREATE TABLE IF NOT EXISTS "PrescriptionFavorite" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PrescriptionFavorite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PrescriptionFavorite_clinicId_doctorId_name_key" ON "PrescriptionFavorite"("clinicId", "doctorId", "name");

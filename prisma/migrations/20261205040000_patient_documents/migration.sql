-- PA07 · Documentos personalizables: tipos nuevos de plantilla, texto y versiones, y documentos emitidos (aditiva).
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'ORDER';
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'BUDGET';
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'PRESCRIPTION';
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'GENERIC';

ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "body" TEXT;
ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "FormTemplateVersion" (
  "id" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "body" TEXT,
  "fields" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FormTemplateVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FormTemplateVersion_templateId_version_key" ON "FormTemplateVersion"("templateId", "version");
DO $$ BEGIN
  ALTER TABLE "FormTemplateVersion" ADD CONSTRAINT "FormTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "FormTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "PatientDocument" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "templateId" TEXT,
  "templateVersion" INTEGER,
  "templateType" "TemplateType" NOT NULL,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "clinical" BOOLEAN NOT NULL DEFAULT true,
  "appointmentId" TEXT,
  "clinicalVisitId" TEXT,
  "treatmentPlanId" TEXT,
  "missingFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "storageKey" TEXT NOT NULL,
  "storageProvider" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
  "sizeBytes" INTEGER NOT NULL,
  "createdById" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "sentVia" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "portalVisible" BOOLEAN NOT NULL DEFAULT false,
  "signedAt" TIMESTAMP(3),
  "signedById" TEXT,
  "signatureProvider" TEXT,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PatientDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PatientDocument_clinicId_patientId_issuedAt_idx" ON "PatientDocument"("clinicId", "patientId", "issuedAt");

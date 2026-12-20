-- 2.6: consentimiento unico versionado por sede y registro de cada aceptacion. Solo agrega.
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "consentVersion" INTEGER;
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "consentAcceptedAt" TIMESTAMP(3);
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "consentOrigin" TEXT;
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "surveysConsent" BOOLEAN;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "consentVersion" INTEGER;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "consentAcceptedAt" TIMESTAMP(3);
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "consentOrigin" TEXT;

CREATE TABLE IF NOT EXISTS "ConsentTemplate" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "sections" JSONB NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConsentTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ConsentTemplate_clinicId_version_key" ON "ConsentTemplate"("clinicId", "version");

CREATE TABLE IF NOT EXISTS "ConsentAcceptance" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT,
    "leadId" TEXT,
    "version" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "channels" JSONB NOT NULL,
    "marketing" BOOLEAN NOT NULL DEFAULT false,
    "applied" BOOLEAN NOT NULL DEFAULT true,
    "recordedByUserId" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConsentAcceptance_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ConsentAcceptance_clinicId_patientId_idx" ON "ConsentAcceptance"("clinicId", "patientId");
CREATE INDEX IF NOT EXISTS "ConsentAcceptance_clinicId_leadId_idx" ON "ConsentAcceptance"("clinicId", "leadId");

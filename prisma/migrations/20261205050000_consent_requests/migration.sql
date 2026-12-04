-- PA04 · Consentimientos por procedimiento, firma a distancia y en tableta (aditiva).
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "templateId" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "templateVersion" INTEGER;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "requestId" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "signerRelation" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "ip" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "userAgent" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "documentId" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "revokeReason" TEXT;
ALTER TABLE "PatientConsent" ADD COLUMN IF NOT EXISTS "revokedById" TEXT;

CREATE TABLE IF NOT EXISTS "TreatmentConsentTemplate" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "treatmentId" TEXT,
  "attentionTypeKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TreatmentConsentTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TreatmentConsentTemplate_templateId_treatmentId_attentionTypeKey_key" ON "TreatmentConsentTemplate"("templateId", "treatmentId", "attentionTypeKey");
CREATE INDEX IF NOT EXISTS "TreatmentConsentTemplate_clinicId_treatmentId_idx" ON "TreatmentConsentTemplate"("clinicId", "treatmentId");
CREATE INDEX IF NOT EXISTS "TreatmentConsentTemplate_clinicId_attentionTypeKey_idx" ON "TreatmentConsentTemplate"("clinicId", "attentionTypeKey");

CREATE TABLE IF NOT EXISTS "ConsentRequest" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "appointmentId" TEXT,
  "templateId" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "textSnapshot" JSONB NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'LINK',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "sentVia" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "consentId" TEXT,
  "documentId" TEXT,
  "signedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsentRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ConsentRequest_tokenHash_key" ON "ConsentRequest"("tokenHash");
CREATE INDEX IF NOT EXISTS "ConsentRequest_clinicId_patientId_status_idx" ON "ConsentRequest"("clinicId", "patientId", "status");
CREATE INDEX IF NOT EXISTS "ConsentRequest_appointmentId_idx" ON "ConsentRequest"("appointmentId");

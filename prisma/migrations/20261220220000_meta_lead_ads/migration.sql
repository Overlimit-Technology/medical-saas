-- 2.7: Lead Ads de Meta. Solo agrega columnas y tablas.
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "source" TEXT;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "metaLeadId" TEXT;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "metaFormId" TEXT;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "metaAdId" TEXT;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "metaCampaignId" TEXT;
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "metaAdsetId" TEXT;
CREATE INDEX IF NOT EXISTS "CrmLead_clinicId_source_idx" ON "CrmLead"("clinicId", "source");

CREATE TABLE IF NOT EXISTS "MetaLeadForm" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "columnId" TEXT,
    "ownerUserId" TEXT,
    "fieldMap" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MetaLeadForm_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "MetaLeadForm_clinicId_formId_key" ON "MetaLeadForm"("clinicId", "formId");
CREATE INDEX IF NOT EXISTS "MetaLeadForm_formId_idx" ON "MetaLeadForm"("formId");

CREATE TABLE IF NOT EXISTS "MetaLeadIntake" (
    "id" TEXT NOT NULL,
    "leadgenId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "formId" TEXT,
    "leadId" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'created',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MetaLeadIntake_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "MetaLeadIntake_leadgenId_key" ON "MetaLeadIntake"("leadgenId");
CREATE INDEX IF NOT EXISTS "MetaLeadIntake_clinicId_createdAt_idx" ON "MetaLeadIntake"("clinicId", "createdAt");

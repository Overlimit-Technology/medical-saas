-- PS12 · Servicio de mensajería: registro de envíos, catálogo de plantillas, consentimiento por canal y calidad del número.
-- Aditiva: columnas opcionales y tablas nuevas.

ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "channelConsent" JSONB;

ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "qualityRating" TEXT;
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "messagingLimitTier" TEXT;
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "qualityCheckedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "OutboundMessage" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT,
    "leadId" TEXT,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "templateName" TEXT,
    "toAddress" TEXT,
    "variables" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "skipReason" TEXT,
    "error" TEXT,
    "providerMessageId" TEXT,
    "costCents" INTEGER,
    "fallbackFromId" TEXT,
    "sendAfter" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OutboundMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "OutboundMessage_providerMessageId_key" ON "OutboundMessage"("providerMessageId");
CREATE INDEX IF NOT EXISTS "OutboundMessage_clinicId_createdAt_idx" ON "OutboundMessage"("clinicId", "createdAt");
CREATE INDEX IF NOT EXISTS "OutboundMessage_clinicId_patientId_createdAt_idx" ON "OutboundMessage"("clinicId", "patientId", "createdAt");
CREATE INDEX IF NOT EXISTS "OutboundMessage_clinicId_leadId_createdAt_idx" ON "OutboundMessage"("clinicId", "leadId", "createdAt");
CREATE INDEX IF NOT EXISTS "OutboundMessage_status_sendAfter_idx" ON "OutboundMessage"("status", "sendAfter");

CREATE TABLE IF NOT EXISTS "WhatsAppTemplate" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'es',
    "category" TEXT NOT NULL DEFAULT 'UTILITY',
    "body" TEXT NOT NULL,
    "variableCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
    "rejectedReason" TEXT,
    "metaTemplateId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "statusAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppTemplate_clinicId_key_key" ON "WhatsAppTemplate"("clinicId", "key");
CREATE INDEX IF NOT EXISTS "WhatsAppTemplate_clinicId_name_idx" ON "WhatsAppTemplate"("clinicId", "name");

DO $$ BEGIN
  ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

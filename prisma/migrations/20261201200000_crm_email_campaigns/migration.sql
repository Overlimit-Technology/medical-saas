-- Campañas de correo con editor por bloques (D-178). Aditiva.
CREATE TABLE "CrmEmailCampaign" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "subject" TEXT NOT NULL DEFAULT '',
  "preheader" TEXT NOT NULL DEFAULT '',
  "design" JSONB NOT NULL DEFAULT '{}',
  "audience" JSONB NOT NULL DEFAULT '{}',
  "scheduledAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "recipients" INTEGER NOT NULL DEFAULT 0,
  "delivered" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "opened" INTEGER NOT NULL DEFAULT 0,
  "clicked" INTEGER NOT NULL DEFAULT 0,
  "unsubscribed" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CrmEmailCampaign_clinicId_status_idx" ON "CrmEmailCampaign"("clinicId", "status");
CREATE INDEX "CrmEmailCampaign_status_scheduledAt_idx" ON "CrmEmailCampaign"("status", "scheduledAt");

CREATE TABLE "CrmEmailRecipient" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL REFERENCES "CrmEmailCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'queued',
  "token" TEXT NOT NULL,
  "error" TEXT,
  "sentAt" TIMESTAMP(3),
  "openedAt" TIMESTAMP(3),
  "clickedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "CrmEmailRecipient_token_key" ON "CrmEmailRecipient"("token");
CREATE UNIQUE INDEX "CrmEmailRecipient_campaignId_email_key" ON "CrmEmailRecipient"("campaignId", "email");
CREATE INDEX "CrmEmailRecipient_campaignId_status_idx" ON "CrmEmailRecipient"("campaignId", "status");

CREATE TABLE "CrmEmailTemplate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "subject" TEXT NOT NULL DEFAULT '',
  "design" JSONB NOT NULL DEFAULT '{}',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CrmEmailTemplate_clinicId_idx" ON "CrmEmailTemplate"("clinicId");

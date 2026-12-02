-- CRM fase 3: formularios de captación, enlaces cortos con QR y flujos (aditiva).
CREATE TABLE "CrmForm" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "intro" TEXT NOT NULL DEFAULT '',
  "fields" JSONB NOT NULL DEFAULT '[]',
  "submitLabel" TEXT NOT NULL DEFAULT 'Enviar',
  "thanks" TEXT NOT NULL DEFAULT '',
  "columnId" TEXT,
  "tags" JSONB NOT NULL DEFAULT '[]',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "views" INTEGER NOT NULL DEFAULT 0,
  "submissions" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "CrmForm_slug_key" ON "CrmForm"("slug");
CREATE INDEX "CrmForm_clinicId_idx" ON "CrmForm"("clinicId");

CREATE TABLE "CrmShortLink" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "targetRef" TEXT,
  "url" TEXT NOT NULL DEFAULT '',
  "maxUses" INTEGER,
  "expiresAt" TIMESTAMP(3),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "scans" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "CrmShortLink_code_key" ON "CrmShortLink"("code");
CREATE INDEX "CrmShortLink_clinicId_idx" ON "CrmShortLink"("clinicId");

CREATE TABLE "CrmShortLinkDay" (
  "linkId" TEXT NOT NULL REFERENCES "CrmShortLink"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "day" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("linkId", "day")
);

CREATE TABLE "CrmFlow" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "trigger" JSONB NOT NULL DEFAULT '{}',
  "steps" JSONB NOT NULL DEFAULT '[]',
  "allowReentry" BOOLEAN NOT NULL DEFAULT false,
  "enrolled" INTEGER NOT NULL DEFAULT 0,
  "completed" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CrmFlow_clinicId_status_idx" ON "CrmFlow"("clinicId", "status");

CREATE TABLE "CrmFlowRun" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "flowId" TEXT NOT NULL REFERENCES "CrmFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "clinicId" TEXT NOT NULL,
  "leadId" TEXT NOT NULL REFERENCES "CrmLead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "step" INTEGER NOT NULL DEFAULT 0,
  "nextAt" TIMESTAMP(3),
  "log" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CrmFlowRun_status_nextAt_idx" ON "CrmFlowRun"("status", "nextAt");
CREATE INDEX "CrmFlowRun_flowId_leadId_idx" ON "CrmFlowRun"("flowId", "leadId");
CREATE INDEX "CrmFlowRun_leadId_idx" ON "CrmFlowRun"("leadId");

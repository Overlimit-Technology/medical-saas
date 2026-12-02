-- Automatizaciones: «Esperar hasta» y versiones (D-179). Aditiva.
ALTER TABLE "CrmFlowRun" ADD COLUMN "waitUntil" TIMESTAMP(3);
CREATE TABLE "CrmFlowVersion" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "flowId" TEXT NOT NULL REFERENCES "CrmFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "trigger" JSONB NOT NULL,
  "graph" JSONB NOT NULL,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CrmFlowVersion_flowId_createdAt_idx" ON "CrmFlowVersion"("flowId", "createdAt");

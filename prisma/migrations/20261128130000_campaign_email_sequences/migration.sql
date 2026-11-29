ALTER TABLE "MassSend" ADD COLUMN "scheduledAt" TIMESTAMP(3), ADD COLUMN "sequenceId" TEXT;
CREATE INDEX "MassSend_status_scheduledAt_idx" ON "MassSend" ("status", "scheduledAt");

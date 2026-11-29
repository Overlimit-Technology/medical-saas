CREATE TABLE "CrmScheduledMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "sendAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CrmScheduledMessage_status_sendAt_idx" ON "CrmScheduledMessage" ("status", "sendAt");
CREATE INDEX "CrmScheduledMessage_clinicId_conversationId_status_idx" ON "CrmScheduledMessage" ("clinicId", "conversationId", "status");
ALTER TABLE "ClinicSettings" ADD COLUMN "crmReplyTargetMinutes" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "ClinicSettings" ADD COLUMN "crmReviewMonths" JSONB;

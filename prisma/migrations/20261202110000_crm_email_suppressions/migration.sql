-- Rebotes y reclamos de spam de las campañas de correo (D-180). Aditiva.
ALTER TABLE "CrmEmailCampaign" ADD COLUMN "bounced" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CrmEmailCampaign" ADD COLUMN "complained" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "CrmEmailSuppression" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CrmEmailSuppression_clinicId_email_key" ON "CrmEmailSuppression"("clinicId", "email");
CREATE INDEX "CrmEmailSuppression_email_idx" ON "CrmEmailSuppression"("email");

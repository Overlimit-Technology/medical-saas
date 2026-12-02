-- Ajustes del CRM: horas de silencio y resumen diario (D-185). Aditiva.
ALTER TABLE "ClinicSettings" ADD COLUMN "crmQuietStart" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "crmQuietEnd" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "crmDailyDigest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ClinicSettings" ADD COLUMN "crmDigestSentOn" TEXT;

-- Puntuación de oportunidades y carpetas de embudos (D-182). Aditiva.
ALTER TABLE "ClinicSettings" ADD COLUMN "crmLeadScoreRules" JSONB;
ALTER TABLE "LeadPipeline" ADD COLUMN "folder" TEXT;

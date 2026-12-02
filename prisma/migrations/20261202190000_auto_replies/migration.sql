-- Respuestas automáticas de la bandeja (aditiva: columna nueva).
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "autoReplies" JSONB;

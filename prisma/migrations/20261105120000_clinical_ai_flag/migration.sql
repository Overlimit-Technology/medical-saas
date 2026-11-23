-- IA en la ficha clinica: apagada por defecto.
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "clinicalAiEnabled" BOOLEAN NOT NULL DEFAULT false;

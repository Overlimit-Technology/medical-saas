-- Rediseño fase 3. Solo agrega columnas.
-- «Me interesa»: temas que el paciente declara (talleres, bienestar, deporte, nutrición). Nunca datos clínicos.
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "interests" JSONB NOT NULL DEFAULT '[]';
-- Registro de incidentes: apagado por defecto; queda encendido donde ya hay registros.
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "incidentsEnabled" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ClinicSettings" SET "incidentsEnabled" = true
WHERE "clinicId" IN (SELECT DISTINCT "clinicId" FROM "AdverseEvent");
INSERT INTO "ClinicSettings" ("id", "clinicId", "incidentsEnabled", "updatedAt")
SELECT 'incidentes_' || a."clinicId", a."clinicId", true, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "clinicId" FROM "AdverseEvent") a
WHERE NOT EXISTS (SELECT 1 FROM "ClinicSettings" s WHERE s."clinicId" = a."clinicId");

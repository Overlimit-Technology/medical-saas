-- Rediseño fase 2: menú lateral a gusto de cada persona y menú inicial de cada cargo. Solo agrega columnas.
ALTER TABLE "ClinicMembership" ADD COLUMN IF NOT EXISTS "menuLayout" JSONB;
ALTER TABLE "AccessProfile" ADD COLUMN IF NOT EXISTS "menuLayout" JSONB;

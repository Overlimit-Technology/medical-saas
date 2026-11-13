-- Rediseño sesión 8: perfiles personalizados y permisos nuevos (decisiones.md D-105 en adelante).
-- Aditiva e idempotente. Traspaso de permisos (arquitectura.md, sección 7): nadie pierde lo que tiene.
--   CAJA   → toda Secretaria que hoy tenga AGENDA (la caja vivía dentro de la agenda).
--   TAREAS → todos.
--   LIQUIDACIONES y REPORTES → nadie más: el Administrador ya tiene todo.
-- La función zensya_backfill_permissions() también la llaman los seeds, para que los datos
-- cargados después de migrar queden igual.
-- Para revertir: DROP TABLE "AccessProfile" (antes ALTER TABLE "User" DROP COLUMN "accessProfileId");
-- los permisos agregados se quitan con array_remove(permissions, 'CAJA' | 'TAREAS').

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "accessProfileId" TEXT;

CREATE TABLE IF NOT EXISTS "AccessProfile" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseRole" "UserRole" NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "homeVariant" TEXT NOT NULL DEFAULT 'recepcion',
    "hiddenModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "template" TEXT,
    "answers" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AccessProfile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AccessProfile_clinicId_idx" ON "AccessProfile"("clinicId");
CREATE UNIQUE INDEX IF NOT EXISTS "AccessProfile_clinicId_name_key" ON "AccessProfile"("clinicId", "name");

DO $$ BEGIN
  ALTER TABLE "User" ADD CONSTRAINT "User_accessProfileId_fkey" FOREIGN KEY ("accessProfileId") REFERENCES "AccessProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "AccessProfile" ADD CONSTRAINT "AccessProfile_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION zensya_backfill_permissions() RETURNS void AS $$
BEGIN
  UPDATE "User" SET "permissions" = array_append("permissions", 'CAJA')
  WHERE "role" = 'SECRETARY' AND 'AGENDA' = ANY("permissions") AND NOT ('CAJA' = ANY("permissions"));

  UPDATE "User" SET "permissions" = array_append("permissions", 'TAREAS')
  WHERE NOT ('TAREAS' = ANY("permissions"));
END;
$$ LANGUAGE plpgsql;

SELECT zensya_backfill_permissions();

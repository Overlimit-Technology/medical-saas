-- Rediseño sesión 4 (hallazgo C-01): cada sede tiene su propio catálogo de tratamientos y precios.
-- Antes había un solo catálogo para todas las clínicas: cambiar un precio lo cambiaba para todas.
--
-- Traspaso (no borra nada):
--   1. Cada tratamiento sin sede queda asignado a la primera sede que lo usa (o a la primera sede creada).
--   2. Las demás sedes reciben una copia con el mismo nombre y precio.
--   3. Los tratamientos de pacientes y los planes de cada sede pasan a apuntar a la copia de su sede.
-- La lógica queda en la función zensya_assign_treatments_to_clinics() para que los seeds la puedan volver a llamar.
-- Para revertir: ver docs/rediseno/decisiones.md (D-63).

ALTER TABLE "Treatment" ADD COLUMN IF NOT EXISTS "clinicId" TEXT;

-- El nombre deja de ser único en toda la plataforma; pasa a ser único dentro de cada sede.
DROP INDEX IF EXISTS "Treatment_name_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Treatment_clinicId_name_key" ON "Treatment"("clinicId", "name");
CREATE INDEX IF NOT EXISTS "Treatment_clinicId_idx" ON "Treatment"("clinicId");

DO $$ BEGIN
  ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION zensya_assign_treatments_to_clinics() RETURNS integer AS $fn$
DECLARE
  t RECORD;
  c RECORD;
  owner_id TEXT;
  copy_id TEXT;
  copies integer := 0;
BEGIN
  FOR t IN SELECT * FROM "Treatment" WHERE "clinicId" IS NULL ORDER BY "id" LOOP
    -- Sede dueña: la primera que lo usa en tratamientos de pacientes o en planes; si nadie, la primera sede.
    SELECT x.cid INTO owner_id FROM (
      SELECT p."clinicId" AS cid, MIN(pt."performedAt") AS first_use
        FROM "PatientTreatment" pt JOIN "Patient" p ON p."id" = pt."patientId"
       WHERE pt."treatmentId" = t."id" GROUP BY p."clinicId"
      UNION ALL
      SELECT tp."clinicId", MIN(tp."createdAt")
        FROM "TreatmentPlanTreatment" tpt JOIN "TreatmentPlan" tp ON tp."id" = tpt."planId"
       WHERE tpt."treatmentId" = t."id" GROUP BY tp."clinicId"
    ) x ORDER BY x.first_use ASC NULLS LAST LIMIT 1;

    IF owner_id IS NULL THEN
      SELECT "id" INTO owner_id FROM "Clinic" ORDER BY "createdAt" ASC, "id" ASC LIMIT 1;
    END IF;
    IF owner_id IS NULL THEN
      CONTINUE; -- todavía no hay sedes: se asigna cuando existan
    END IF;

    -- Si la sede dueña ya tiene uno con ese nombre (traspaso repetido), se reutiliza ese.
    SELECT "id" INTO copy_id FROM "Treatment" WHERE "clinicId" = owner_id AND "name" = t."name" AND "id" <> t."id" LIMIT 1;
    IF copy_id IS NULL THEN
      UPDATE "Treatment" SET "clinicId" = owner_id WHERE "id" = t."id";
    ELSE
      UPDATE "PatientTreatment" pt SET "treatmentId" = copy_id FROM "Patient" p
       WHERE pt."patientId" = p."id" AND p."clinicId" = owner_id AND pt."treatmentId" = t."id";
      UPDATE "TreatmentPlanTreatment" tpt SET "treatmentId" = copy_id FROM "TreatmentPlan" tp
       WHERE tpt."planId" = tp."id" AND tp."clinicId" = owner_id AND tpt."treatmentId" = t."id";
    END IF;

    -- Copia para cada otra sede, y sus registros pasan a la copia.
    FOR c IN SELECT "id" FROM "Clinic" WHERE "id" <> owner_id LOOP
      SELECT "id" INTO copy_id FROM "Treatment" WHERE "clinicId" = c."id" AND "name" = t."name" LIMIT 1;
      IF copy_id IS NULL THEN
        copy_id := 'trt_' || substr(md5(t."id" || ':' || c."id"), 1, 20);
        INSERT INTO "Treatment" ("id", "clinicId", "name", "price") VALUES (copy_id, c."id", t."name", t."price")
        ON CONFLICT ("id") DO NOTHING;
        copies := copies + 1;
      END IF;
      UPDATE "PatientTreatment" pt SET "treatmentId" = copy_id FROM "Patient" p
       WHERE pt."patientId" = p."id" AND p."clinicId" = c."id" AND pt."treatmentId" = t."id";
      UPDATE "TreatmentPlanTreatment" tpt SET "treatmentId" = copy_id FROM "TreatmentPlan" tp
       WHERE tpt."planId" = tp."id" AND tp."clinicId" = c."id" AND tpt."treatmentId" = t."id";
    END LOOP;
  END LOOP;
  RETURN copies;
END;
$fn$ LANGUAGE plpgsql;

SELECT zensya_assign_treatments_to_clinics();


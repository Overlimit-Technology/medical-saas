-- Rediseño sesión 9: vacaciones con modelo propio (decisiones.md D-113 en adelante, hallazgo B-11).
-- Antes cada solicitud era un InternalAlert con referenceType 'VACATION' y el JSON en "message";
-- los límites, referenceType 'VACATION_LIMIT'. Aquí se copian a tablas propias (traspaso idempotente
-- por legacyAlertId). Las alertas originales NO se borran.
-- Para revertir: DROP TABLE "VacationRequest", "VacationLimit"; DROP TYPE "VacationRequestStatus".

DO $$ BEGIN
  CREATE TYPE "VacationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "VacationRequest" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "note" TEXT,
    "status" "VacationRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "legacyAlertId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "VacationRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "VacationLimit" (
    "clinicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "maxConsecutiveDays" INTEGER NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "VacationLimit_pkey" PRIMARY KEY ("clinicId","userId")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VacationRequest_legacyAlertId_key" ON "VacationRequest"("legacyAlertId");
CREATE INDEX IF NOT EXISTS "VacationRequest_clinicId_status_idx" ON "VacationRequest"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "VacationRequest_userId_startDate_idx" ON "VacationRequest"("userId", "startDate");

DO $$ BEGIN
  ALTER TABLE "VacationRequest" ADD CONSTRAINT "VacationRequest_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VacationRequest" ADD CONSTRAINT "VacationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VacationLimit" ADD CONSTRAINT "VacationLimit_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VacationLimit" ADD CONSTRAINT "VacationLimit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Traspaso: una fila por alerta; si el JSON está dañado o sin fechas, se salta (queda la alerta original).
CREATE OR REPLACE FUNCTION zensya_backfill_vacations() RETURNS void AS $$
DECLARE
  r RECORD;
  j JSONB;
  st TEXT;
BEGIN
  FOR r IN SELECT * FROM "InternalAlert" WHERE "referenceType" = 'VACATION'
    AND NOT EXISTS (SELECT 1 FROM "VacationRequest" v WHERE v."legacyAlertId" = "InternalAlert"."id")
  LOOP
    BEGIN
      j := r."message"::jsonb;
    EXCEPTION WHEN others THEN
      CONTINUE;
    END;
    IF coalesce(j->>'startDate', '') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(j->>'endDate', '') !~ '^\d{4}-\d{2}-\d{2}$' THEN
      CONTINUE;
    END IF;
    st := CASE j->>'status' WHEN 'approved' THEN 'APPROVED' WHEN 'rejected' THEN 'REJECTED' ELSE 'PENDING' END;
    INSERT INTO "VacationRequest" ("id", "clinicId", "userId", "startDate", "endDate", "note", "status", "reviewerId", "reviewedAt", "legacyAlertId", "createdAt", "updatedAt")
    VALUES (
      'vac_' || r."id", r."clinicId", r."createdById", j->>'startDate', j->>'endDate', nullif(j->>'note', ''),
      st::"VacationRequestStatus", j->>'reviewerId',
      CASE WHEN j->>'reviewedAt' IS NULL THEN NULL ELSE (j->>'reviewedAt')::timestamptz END,
      r."id", r."createdAt", r."updatedAt"
    );
  END LOOP;

  -- Límites: el más reciente por persona y sede.
  FOR r IN
    SELECT DISTINCT ON (a."clinicId", (a."message"::jsonb)->>'userId') a."clinicId", a."message", a."createdById", a."updatedAt"
    FROM "InternalAlert" a
    WHERE a."referenceType" = 'VACATION_LIMIT' AND a."message" ~ '^\s*\{'
    ORDER BY a."clinicId", (a."message"::jsonb)->>'userId', a."updatedAt" DESC
  LOOP
    j := r."message"::jsonb;
    IF (j->>'userId') IS NULL OR (j->>'maxConsecutiveDays') IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = j->>'userId') THEN CONTINUE; END IF;
    INSERT INTO "VacationLimit" ("clinicId", "userId", "maxConsecutiveDays", "updatedBy", "updatedAt")
    VALUES (r."clinicId", j->>'userId', (j->>'maxConsecutiveDays')::int, r."createdById", r."updatedAt")
    ON CONFLICT ("clinicId", "userId") DO NOTHING;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

SELECT zensya_backfill_vacations();

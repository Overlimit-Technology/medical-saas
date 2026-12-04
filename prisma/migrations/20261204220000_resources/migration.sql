-- PA11 · Recursos reservables: boxes (uno por cada Box), salas y equipos por sede.
-- Cada tratamiento declara los recursos que necesita (filas con el mismo "slot" son alternativas:
-- basta una libre) y cada cita guarda los que reservó (aditiva).
CREATE TABLE IF NOT EXISTS "Resource" (
  "id"        TEXT NOT NULL,
  "clinicId"  TEXT NOT NULL,
  "name"      TEXT NOT NULL,
  "kind"      TEXT NOT NULL DEFAULT 'EQUIPMENT',
  "boxId"     TEXT,
  "status"    TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes"     TEXT,
  "isActive"  BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Resource_boxId_key" ON "Resource"("boxId");
CREATE UNIQUE INDEX IF NOT EXISTS "Resource_clinicId_name_key" ON "Resource"("clinicId", "name");
CREATE INDEX IF NOT EXISTS "Resource_clinicId_isActive_idx" ON "Resource"("clinicId", "isActive");
DO $$ BEGIN
  ALTER TABLE "Resource" ADD CONSTRAINT "Resource_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Resource" ADD CONSTRAINT "Resource_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "TreatmentResource" (
  "id"          TEXT NOT NULL,
  "treatmentId" TEXT NOT NULL,
  "resourceId"  TEXT NOT NULL,
  "slot"        INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "TreatmentResource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TreatmentResource_treatmentId_resourceId_key" ON "TreatmentResource"("treatmentId", "resourceId");
CREATE INDEX IF NOT EXISTS "TreatmentResource_resourceId_idx" ON "TreatmentResource"("resourceId");
DO $$ BEGIN
  ALTER TABLE "TreatmentResource" ADD CONSTRAINT "TreatmentResource_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TreatmentResource" ADD CONSTRAINT "TreatmentResource_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AppointmentResource" (
  "id"            TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "resourceId"    TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppointmentResource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AppointmentResource_appointmentId_resourceId_key" ON "AppointmentResource"("appointmentId", "resourceId");
CREATE INDEX IF NOT EXISTS "AppointmentResource_resourceId_idx" ON "AppointmentResource"("resourceId");
DO $$ BEGIN
  ALTER TABLE "AppointmentResource" ADD CONSTRAINT "AppointmentResource_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AppointmentResource" ADD CONSTRAINT "AppointmentResource_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Un recurso de tipo box por cada Box (mismo nombre; si el nombre ya lo usa otro recurso, se agrega « (box)»).
INSERT INTO "Resource" ("id", "clinicId", "name", "kind", "boxId", "status", "isActive", "createdAt", "updatedAt")
SELECT 'res_' || b."id", b."clinicId",
       CASE WHEN EXISTS (SELECT 1 FROM "Resource" r WHERE r."clinicId" = b."clinicId" AND r."name" = b."name") THEN b."name" || ' (box)' ELSE b."name" END,
       'BOX', b."id", 'ACTIVE', b."isActive", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Box" b
WHERE NOT EXISTS (SELECT 1 FROM "Resource" r WHERE r."boxId" = b."id");

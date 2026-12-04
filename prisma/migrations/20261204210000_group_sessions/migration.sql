-- PA17 · Sesiones grupales: un bloque de la agenda (profesional, box y hora) con cupo para varios pacientes.
-- Cada participante tiene su propia cita (Appointment.groupSessionId), así recordatorio, llegada, cobro y atención
-- funcionan igual que en una cita individual (aditiva).
CREATE TABLE IF NOT EXISTS "GroupSession" (
  "id"          TEXT NOT NULL,
  "clinicId"    TEXT NOT NULL,
  "title"       TEXT NOT NULL,
  "doctorId"    TEXT NOT NULL,
  "boxId"       TEXT NOT NULL,
  "treatmentId" TEXT,
  "startAt"     TIMESTAMP(3) NOT NULL,
  "endAt"       TIMESTAMP(3) NOT NULL,
  "capacity"    INTEGER NOT NULL,
  "status"      TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes"       TEXT,
  "createdById" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GroupSession_clinicId_startAt_idx" ON "GroupSession"("clinicId", "startAt");
DO $$ BEGIN
  ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "groupSessionId" TEXT;
CREATE INDEX IF NOT EXISTS "Appointment_groupSessionId_idx" ON "Appointment"("groupSessionId");
DO $$ BEGIN
  ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_groupSessionId_fkey" FOREIGN KEY ("groupSessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

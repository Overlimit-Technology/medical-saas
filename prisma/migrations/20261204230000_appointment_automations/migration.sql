-- OP01 · Automatizaciones de citas: reglas «cuando pasa X con una cita → crear tarea, enviar mensaje o
-- avisar al equipo», con su registro de ejecuciones. Una regla corre una sola vez por cita (índice único).
CREATE TABLE IF NOT EXISTS "AppointmentAutomation" (
  "id"          TEXT NOT NULL,
  "clinicId"    TEXT NOT NULL,
  "name"        TEXT NOT NULL,
  "enabled"     BOOLEAN NOT NULL DEFAULT true,
  "trigger"     TEXT NOT NULL,
  "offsetHours" INTEGER NOT NULL DEFAULT 0,
  "action"      TEXT NOT NULL,
  "config"      JSONB NOT NULL DEFAULT '{}',
  "activeSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppointmentAutomation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AppointmentAutomation_clinicId_enabled_idx" ON "AppointmentAutomation"("clinicId", "enabled");
DO $$ BEGIN
  ALTER TABLE "AppointmentAutomation" ADD CONSTRAINT "AppointmentAutomation_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AppointmentAutomation" ADD CONSTRAINT "AppointmentAutomation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AutomationRun" (
  "id"            TEXT NOT NULL,
  "clinicId"      TEXT NOT NULL,
  "automationId"  TEXT NOT NULL,
  "appointmentId" TEXT,
  "status"        TEXT NOT NULL,
  "detail"        TEXT,
  "taskId"        TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AutomationRun_automationId_appointmentId_key" ON "AutomationRun"("automationId", "appointmentId");
CREATE INDEX IF NOT EXISTS "AutomationRun_automationId_createdAt_idx" ON "AutomationRun"("automationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AutomationRun_clinicId_createdAt_idx" ON "AutomationRun"("clinicId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "AppointmentAutomation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

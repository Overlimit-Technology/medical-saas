-- PA15 · Autogestión de citas: plazos por sede y marca de reagendamiento (aditiva).
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "selfServiceCancelHours" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "selfServiceRescheduleHours" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "allowRescheduleToOtherProfessional" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "rescheduledAt" TIMESTAMP(3);
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "rescheduledVia" TEXT;

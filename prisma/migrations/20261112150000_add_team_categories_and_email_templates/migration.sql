-- Rediseño sesión 4 (hallazgo A-N7): estas tablas estaban en schema.prisma pero sin migración
-- (se habían creado con `prisma db push`). Sin ellas, una base nueva deja el menú vacío y la agenda sin citas.
-- Todo es idempotente: si la base ya las tiene (por ejemplo producción), no cambia nada.

DO $$ BEGIN
  CREATE TYPE "EmailTemplateType" AS ENUM ('APPOINTMENT_CONFIRMATION', 'APPOINTMENT_REMINDER', 'APPOINTMENT_CANCELLATION', 'PATIENT_WELCOME', 'USER_WELCOME', 'PAYMENT_UPDATE', 'PROFESSIONAL_PAYOUT', 'INTERNAL_ALERT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "TeamCategory" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TeamCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TeamCategory_clinicId_name_key" ON "TeamCategory"("clinicId", "name");
DO $$ BEGIN
  ALTER TABLE "TeamCategory" ADD CONSTRAINT "TeamCategory_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "UserProfile" ADD COLUMN IF NOT EXISTS "teamCategoryId" TEXT;
DO $$ BEGIN
  ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_teamCategoryId_fkey" FOREIGN KEY ("teamCategoryId") REFERENCES "TeamCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "EmailTemplate" (
    "id" TEXT NOT NULL,
    "clinicSettingsId" TEXT NOT NULL,
    "eventType" "EmailTemplateType" NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EmailTemplate_clinicSettingsId_eventType_key" ON "EmailTemplate"("clinicSettingsId", "eventType");
DO $$ BEGIN
  ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_clinicSettingsId_fkey" FOREIGN KEY ("clinicSettingsId") REFERENCES "ClinicSettings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

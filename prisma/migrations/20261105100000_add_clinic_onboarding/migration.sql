-- Tipo de especialidad de la clínica (kine, psicologia, medicina-general, etc.)
-- y timestamp de cuándo completó el onboarding. NULL = onboarding pendiente.
ALTER TABLE "Clinic" ADD COLUMN "clinicType" TEXT;
ALTER TABLE "Clinic" ADD COLUMN "onboardingCompletedAt" TIMESTAMP(3);

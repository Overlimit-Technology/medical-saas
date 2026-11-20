-- Sobrecupos: citas extra agendadas encima de una hora ya ocupada del profesional.
ALTER TABLE "Appointment" ADD COLUMN "isOverbook" BOOLEAN NOT NULL DEFAULT false;

-- Configuracion por clinica: activar sobrecupos y tope diario por profesional (0 = sin limite).
ALTER TABLE "ClinicSettings" ADD COLUMN "overbookingEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ClinicSettings" ADD COLUMN "overbookingMaxPerDay" INTEGER NOT NULL DEFAULT 2;

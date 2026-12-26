-- Solo agrega.
-- Días y horas en que atiende cada profesional en la sede (vacío = los de la clínica) y cuánto duran sus citas.
ALTER TABLE "ClinicMembership" ADD COLUMN "weeklyHours" JSONB,
ADD COLUMN "visitMinutes" INTEGER;

-- A qué viene la persona: Cobrar ya trae el tratamiento y el precio.
ALTER TABLE "Appointment" ADD COLUMN "treatmentId" TEXT;
CREATE INDEX "Appointment_treatmentId_idx" ON "Appointment"("treatmentId");
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Quién hace cada tratamiento y qué atención espera quien está en la lista (vacío = cualquiera).
ALTER TABLE "Treatment" ADD COLUMN "area" TEXT;
ALTER TABLE "WaitlistEntry" ADD COLUMN "area" TEXT;

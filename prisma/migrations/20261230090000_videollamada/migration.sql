-- Solo agrega (PA08, telemedicina).
-- Enlace fijo de videollamada de cada profesional en la sede (Meet, Zoom, Teams u otro).
ALTER TABLE "ClinicMembership" ADD COLUMN "videoLink" TEXT;

-- Con enlace, la cita es por videollamada; vacío, es presencial.
ALTER TABLE "Appointment" ADD COLUMN "videoLink" TEXT;

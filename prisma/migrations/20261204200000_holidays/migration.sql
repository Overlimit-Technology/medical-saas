-- PA01 · Feriados de Chile, cierres por sede y origen de la reserva online (aditiva).

-- Feriados por año, cargados con scripts/sync-holidays.ts desde una fuente externa (se guarda cuál).
-- regionCode = '' para los nacionales; ISO 3166-2 (p. ej. 'CL-AP') para los regionales.
CREATE TABLE IF NOT EXISTS "Holiday" (
  "id"         TEXT NOT NULL,
  "date"       TEXT NOT NULL,
  "year"       INTEGER NOT NULL,
  "name"       TEXT NOT NULL,
  "regionCode" TEXT NOT NULL DEFAULT '',
  "source"     TEXT NOT NULL,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Holiday_date_regionCode_key" ON "Holiday"("date", "regionCode");
CREATE INDEX IF NOT EXISTS "Holiday_year_idx" ON "Holiday"("year");

-- Cierres propios de la sede (CLOSED) o feriados que la sede trabaja (OPEN).
CREATE TABLE IF NOT EXISTS "ClinicClosure" (
  "id"          TEXT NOT NULL,
  "clinicId"    TEXT NOT NULL,
  "date"        TEXT NOT NULL,
  "kind"        TEXT NOT NULL DEFAULT 'CLOSED',
  "name"        TEXT,
  "createdById" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicClosure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClinicClosure_clinicId_date_key" ON "ClinicClosure"("clinicId", "date");
DO $$ BEGIN
  ALTER TABLE "ClinicClosure" ADD CONSTRAINT "ClinicClosure_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Región de la sede para los feriados regionales.
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "regionCode" TEXT;

-- Origen de la reserva online (FI01): parámetro c y utm_*.
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "bookingCampaign" TEXT;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "utmSource" TEXT;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "utmMedium" TEXT;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "utmCampaign" TEXT;

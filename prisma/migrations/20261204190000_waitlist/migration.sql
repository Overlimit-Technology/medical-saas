-- PA16 · Lista de espera de citas (aditiva).
CREATE TABLE IF NOT EXISTS "WaitlistEntry" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "doctorId" TEXT,
  "fromDate" TEXT NOT NULL,
  "toDate" TEXT NOT NULL,
  "timePreference" TEXT NOT NULL DEFAULT 'any',
  "priority" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "source" TEXT NOT NULL DEFAULT 'reception',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT,
  "bookedAppointmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WaitlistEntry_clinicId_status_idx" ON "WaitlistEntry"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "WaitlistEntry_clinicId_patientId_idx" ON "WaitlistEntry"("clinicId", "patientId");

CREATE TABLE IF NOT EXISTS "WaitlistOffer" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "slotKey" TEXT NOT NULL,
  "doctorId" TEXT NOT NULL,
  "startAt" TIMESTAMP(3) NOT NULL,
  "endAt" TIMESTAMP(3) NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "round" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "appointmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaitlistOffer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistOffer_tokenHash_key" ON "WaitlistOffer"("tokenHash");
CREATE INDEX IF NOT EXISTS "WaitlistOffer_clinicId_status_expiresAt_idx" ON "WaitlistOffer"("clinicId", "status", "expiresAt");
CREATE INDEX IF NOT EXISTS "WaitlistOffer_slotKey_idx" ON "WaitlistOffer"("slotKey");
-- Un cupo se toma una sola vez: a lo más una oferta aceptada por cupo.
CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistOffer_slotKey_accepted_key" ON "WaitlistOffer"("slotKey") WHERE "status" = 'ACCEPTED';

DO $$ BEGIN
  ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WaitlistOffer" ADD CONSTRAINT "WaitlistOffer_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WaitlistEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "waitlistOfferMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "waitlistGroupSize" INTEGER NOT NULL DEFAULT 3;

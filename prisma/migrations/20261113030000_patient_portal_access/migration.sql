-- Rediseño sesión 9: acceso del paciente a su portal por enlace personal (decisiones.md D-116).
-- Aditiva e idempotente. Para revertir: DROP TABLE "PatientPortalAccess".

CREATE TABLE IF NOT EXISTS "PatientPortalAccess" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PatientPortalAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PatientPortalAccess_tokenHash_key" ON "PatientPortalAccess"("tokenHash");
CREATE INDEX IF NOT EXISTS "PatientPortalAccess_patientId_idx" ON "PatientPortalAccess"("patientId");

DO $$ BEGIN
  ALTER TABLE "PatientPortalAccess" ADD CONSTRAINT "PatientPortalAccess_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "PatientPortalAccess" ADD CONSTRAINT "PatientPortalAccess_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

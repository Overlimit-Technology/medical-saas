-- PS03: plan de cada sede (aditiva). Las sedes que ya existen quedan "grandfathered": conservan todo (Enterprise)
-- hasta que el equipo decida su plan; el plan se toma del nombre libre que tenían (si no lo hay, Enterprise).
CREATE TABLE "ClinicSubscription" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "planKey" TEXT NOT NULL DEFAULT 'basic',
    "grandfathered" BOOLEAN NOT NULL DEFAULT false,
    "extraProfessionals" INTEGER NOT NULL DEFAULT 0,
    "extraSites" INTEGER NOT NULL DEFAULT 0,
    "aiModules" JSONB NOT NULL DEFAULT '{}',
    "overrides" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicSubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClinicSubscription_clinicId_key" ON "ClinicSubscription"("clinicId");

ALTER TABLE "ClinicSubscription" ADD CONSTRAINT "ClinicSubscription_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ClinicSubscription" ("id", "clinicId", "planKey", "grandfathered", "notes", "updatedAt")
SELECT
    'sub_' || c."id",
    c."id",
    CASE
        WHEN lower(coalesce(c."planName", '')) ~ '\menterprise\M' THEN 'enterprise'
        WHEN lower(coalesce(c."planName", '')) ~ '\mpro\M' THEN 'pro'
        WHEN lower(coalesce(c."planName", '')) ~ '\mbasic\M' THEN 'basic'
        ELSE 'enterprise'
    END,
    true,
    'Sede anterior a los planes (PS03): conserva todo hasta que el equipo decida su plan.',
    CURRENT_TIMESTAMP
FROM "Clinic" c;

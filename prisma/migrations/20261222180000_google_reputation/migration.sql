-- XC07 · Reputación en Google por clínica (OAuth a Business Profile y respaldo con Places API).
-- Solo aditiva e idempotente (la base es compartida con producción).

CREATE TABLE IF NOT EXISTS "GoogleReputation" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
    "refreshTokenEnc" TEXT,
    "googleEmail" TEXT,
    "accountName" TEXT,
    "locationName" TEXT,
    "locationTitle" TEXT,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3),
    "placeId" TEXT,
    "placeName" TEXT,
    "source" TEXT,
    "rating" DOUBLE PRECISION,
    "totalReviews" INTEGER,
    "newThisMonth" INTEGER,
    "month" TEXT,
    "latestReviews" JSONB,
    "syncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GoogleReputation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GoogleReputation_clinicId_key" ON "GoogleReputation"("clinicId");

-- Puerta de reseñas (D-186): el paciente califica primero; 4–5 va a Google y 1–3 queda en privado. Aditiva.
ALTER TABLE "ClinicSettings" ADD COLUMN "reviewGateKey" TEXT;
CREATE UNIQUE INDEX "ClinicSettings_reviewGateKey_key" ON "ClinicSettings"("reviewGateKey");

CREATE TABLE "ReviewFeedback" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    CONSTRAINT "ReviewFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReviewFeedback_clinicId_createdAt_idx" ON "ReviewFeedback"("clinicId", "createdAt");
ALTER TABLE "ReviewFeedback" ADD CONSTRAINT "ReviewFeedback_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- F-006 · Recetas estructuradas. Solo crea una tabla nueva: no toca datos existentes.
-- CreateTable
CREATE TABLE "Prescription" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "appointmentId" TEXT,
    "doctorId" TEXT NOT NULL,
    "items" TEXT NOT NULL,
    "notes" TEXT,
    "drugKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "control" TEXT,
    "documentId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Prescription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Prescription_clinicId_patientId_createdAt_idx" ON "Prescription"("clinicId", "patientId", "createdAt");

-- CreateIndex
CREATE INDEX "Prescription_clinicId_doctorId_createdAt_idx" ON "Prescription"("clinicId", "doctorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Prescription_clinicId_number_key" ON "Prescription"("clinicId", "number");


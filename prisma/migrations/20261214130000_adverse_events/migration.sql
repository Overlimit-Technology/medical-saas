-- CreateTable
CREATE TABLE "AdverseEvent" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "folio" INTEGER NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REPORTADO',
    "place" TEXT,
    "description" TEXT NOT NULL,
    "immediateActions" TEXT,
    "analysis" TEXT,
    "correctiveActions" TEXT,
    "patientId" TEXT,
    "patientInformed" BOOLEAN NOT NULL DEFAULT false,
    "reportedById" TEXT NOT NULL,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdverseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdverseEvent_clinicId_occurredAt_idx" ON "AdverseEvent"("clinicId", "occurredAt");

-- CreateIndex
CREATE INDEX "AdverseEvent_clinicId_status_idx" ON "AdverseEvent"("clinicId", "status");

-- CreateIndex
CREATE INDEX "AdverseEvent_patientId_idx" ON "AdverseEvent"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "AdverseEvent_clinicId_folio_key" ON "AdverseEvent"("clinicId", "folio");

-- AddForeignKey
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


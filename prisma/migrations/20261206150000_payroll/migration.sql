-- GC03 · Remuneraciones: reglas de comisión por convenio, ajustes del mes (bonos, descuentos y anticipos)
-- y los montos de la liquidación aprobada en la boleta del profesional. Aditiva.

-- AlterTable
ALTER TABLE "CommissionRule" ADD COLUMN "agreementId" TEXT;

-- AlterTable
ALTER TABLE "ProfessionalInvoice" ADD COLUMN "payMode" TEXT NOT NULL DEFAULT 'SPLIT',
ADD COLUMN "commissionAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "deductionAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "advanceAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "payableAmount" DECIMAL(12,2),
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "approvedById" TEXT;

-- CreateTable
CREATE TABLE "PayoutAdjustment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'AMOUNT',
    "value" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,

    CONSTRAINT "PayoutAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayoutAdjustment_clinicId_month_doctorId_idx" ON "PayoutAdjustment"("clinicId", "month", "doctorId");

-- Rediseno sesion 3: medio de pago (opcional) y cierre de caja guardado. Solo agrega; no toca datos existentes.
-- Para revertir: DROP TABLE "CashClosure"; ALTER TABLE "PaymentHistory" DROP COLUMN "method"; ALTER TABLE "CashMovement" DROP COLUMN "method"; DROP TYPE "PaymentMethod";

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'DEBIT', 'CREDIT', 'TRANSFER', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "PaymentHistory" ADD COLUMN IF NOT EXISTS "method" "PaymentMethod";
ALTER TABLE "CashMovement" ADD COLUMN IF NOT EXISTS "method" "PaymentMethod";

-- CreateTable
CREATE TABLE IF NOT EXISTS "CashClosure" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "closedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalIncome" DECIMAL(12,2) NOT NULL,
    "totalExpense" DECIMAL(12,2) NOT NULL,
    "totalsByMethod" JSONB NOT NULL DEFAULT '{}',
    "paidCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,
    "pendingAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CashClosure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CashClosure_clinicId_businessDate_key" ON "CashClosure"("clinicId", "businessDate");
CREATE INDEX IF NOT EXISTS "CashClosure_clinicId_closedAt_idx" ON "CashClosure"("clinicId", "closedAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "CashClosure" ADD CONSTRAINT "CashClosure_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "CashClosure" ADD CONSTRAINT "CashClosure_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

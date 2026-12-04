-- GC08 · Presupuestos de tratamiento (aditiva).
DO $$ BEGIN
  CREATE TYPE "BudgetStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Budget" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "treatmentPlanId" TEXT,
  "title" TEXT NOT NULL,
  "status" "BudgetStatus" NOT NULL DEFAULT 'DRAFT',
  "subtotal" INTEGER NOT NULL,
  "discountTotal" INTEGER NOT NULL DEFAULT 0,
  "total" INTEGER NOT NULL,
  "acceptedTotal" INTEGER NOT NULL DEFAULT 0,
  "discount" JSONB,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "paymentTerms" TEXT,
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "authorizedById" TEXT,
  "documentId" TEXT,
  "tokenHash" TEXT,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3),
  "sentVia" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "portalVisible" BOOLEAN NOT NULL DEFAULT false,
  "acceptedAt" TIMESTAMP(3),
  "acceptedVia" TEXT,
  "acceptedName" TEXT,
  "acceptedIp" TEXT,
  "acceptedById" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Budget_clinicId_number_key" ON "Budget"("clinicId", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "Budget_tokenHash_key" ON "Budget"("tokenHash");
CREATE INDEX IF NOT EXISTS "Budget_clinicId_status_idx" ON "Budget"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "Budget_clinicId_patientId_idx" ON "Budget"("clinicId", "patientId");

CREATE TABLE IF NOT EXISTS "BudgetItem" (
  "id" TEXT NOT NULL,
  "budgetId" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "treatmentId" TEXT,
  "stage" TEXT,
  "description" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" INTEGER NOT NULL,
  "discountAmount" INTEGER NOT NULL DEFAULT 0,
  "total" INTEGER NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  CONSTRAINT "BudgetItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BudgetItem_budgetId_idx" ON "BudgetItem"("budgetId");
DO $$ BEGIN
  ALTER TABLE "BudgetItem" ADD CONSTRAINT "BudgetItem_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "SaleItem" ADD COLUMN IF NOT EXISTS "budgetItemId" TEXT;
CREATE INDEX IF NOT EXISTS "SaleItem_budgetItemId_idx" ON "SaleItem"("budgetItemId");

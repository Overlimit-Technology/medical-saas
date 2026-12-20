-- 3.4 · Máquinas externas y conciliación con la cartola (aditiva).
ALTER TABLE "SalePayment" ADD COLUMN IF NOT EXISTS "externalMachine" TEXT;
ALTER TABLE "SalePayment" ADD COLUMN IF NOT EXISTS "authCode" TEXT;
ALTER TABLE "SalePayment" ADD COLUMN IF NOT EXISTS "last4" TEXT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "reconcileToleranceMinutes" INTEGER;

CREATE TABLE IF NOT EXISTS "ExternalCardMachine" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExternalCardMachine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExternalCardMachine_clinicId_name_key" ON "ExternalCardMachine"("clinicId", "name");

CREATE TABLE IF NOT EXISTS "StatementImport" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "machineName" TEXT NOT NULL,
  "format" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "duplicates" INTEGER NOT NULL DEFAULT 0,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "dateFrom" TEXT,
  "dateTo" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StatementImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StatementImport_clinicId_createdAt_idx" ON "StatementImport"("clinicId", "createdAt");

CREATE TABLE IF NOT EXISTS "StatementLine" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "importId" TEXT NOT NULL,
  "machineName" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "hasTime" BOOLEAN NOT NULL DEFAULT true,
  "amount" INTEGER NOT NULL,
  "authCode" TEXT,
  "last4" TEXT,
  "fingerprint" TEXT NOT NULL,
  "raw" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'BANK_ONLY',
  "salePaymentId" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StatementLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "StatementLine_clinicId_fingerprint_key" ON "StatementLine"("clinicId", "fingerprint");
CREATE INDEX IF NOT EXISTS "StatementLine_clinicId_day_idx" ON "StatementLine"("clinicId", "day");
DO $$ BEGIN
  ALTER TABLE "StatementLine" ADD CONSTRAINT "StatementLine_importId_fkey" FOREIGN KEY ("importId") REFERENCES "StatementImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "StatementMapping" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "mapping" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StatementMapping_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "StatementMapping_clinicId_name_key" ON "StatementMapping"("clinicId", "name");

CREATE TABLE IF NOT EXISTS "ReconciliationReview" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "salePaymentId" TEXT NOT NULL,
  "reviewedById" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReconciliationReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReconciliationReview_salePaymentId_key" ON "ReconciliationReview"("salePaymentId");

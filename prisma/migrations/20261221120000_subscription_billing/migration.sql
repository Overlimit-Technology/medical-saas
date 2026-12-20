-- 3.5 · Cobro de la suscripcion a las clinicas (Flow + pago manual) y auditoria del super-admin.
-- Migracion ADITIVA y re-ejecutable: tipos, tablas, columnas nullable o con default e indices nuevos.
-- Compatible con la migracion 20261124120000_superadmin_gestion de feat-superadmin si ya se aplico en la base
-- compartida: todo usa IF NOT EXISTS. No crea el modelo Plan ni las tablas de IA de esa rama.

DO $$ BEGIN
  CREATE TYPE "SubscriptionChargeStatus" AS ENUM ('PENDING', 'PAID', 'OVERDUE', 'VOID');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "SubscriptionPaymentMethod" AS ENUM ('TRANSFER', 'CARD', 'CASH', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ClinicSuspensionReason" AS ENUM ('FALTA_PAGO', 'SOLICITUD_CLIENTE', 'USO_INDEBIDO', 'OTRO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "billingDay" INTEGER;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "billingMethod" "SubscriptionPaymentMethod";
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3);
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "suspensionReason" "ClinicSuspensionReason";
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "suspensionNote" TEXT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "graceUntil" TIMESTAMP(3);
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "billingReadOnlyAt" TIMESTAMP(3);
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "flowCustomerId" TEXT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "cardBrand" TEXT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "cardLast4" TEXT;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "cardRegisteredAt" TIMESTAMP(3);

ALTER TABLE "ClinicSubscription" ADD COLUMN IF NOT EXISTS "pendingPlanKey" TEXT;
ALTER TABLE "ClinicSubscription" ADD COLUMN IF NOT EXISTS "pendingFrom" TEXT;

CREATE TABLE IF NOT EXISTS "SubscriptionCharge" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "planName" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" "SubscriptionChargeStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "lastReminderAt" TIMESTAMP(3),
    "reminderCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SubscriptionCharge_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'MONTHLY';
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "netClp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "ivaClp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "lines" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'CLP';
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "lastAttemptAt" TIMESTAMP(3);
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "lastError" TEXT;
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "flowOrder" TEXT;
ALTER TABLE "SubscriptionCharge" ADD COLUMN IF NOT EXISTS "invoiceRef" TEXT;

CREATE TABLE IF NOT EXISTS "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "chargeId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "method" "SubscriptionPaymentMethod" NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "recordedByUserId" TEXT,
    "recordedByEmail" TEXT NOT NULL,
    "receiptEmailStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SuperAdminAuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" TEXT,
    "actorEmail" TEXT NOT NULL,
    "clinicId" TEXT,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "note" TEXT,
    CONSTRAINT "SuperAdminAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BillingSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "entryPriceClp" INTEGER DEFAULT 990,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByEmail" TEXT,
    CONSTRAINT "BillingSettings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SubscriptionCharge_status_dueDate_idx" ON "SubscriptionCharge"("status", "dueDate");
CREATE INDEX IF NOT EXISTS "SubscriptionCharge_dueDate_idx" ON "SubscriptionCharge"("dueDate");
CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionCharge_clinicId_period_key" ON "SubscriptionCharge"("clinicId", "period");
CREATE INDEX IF NOT EXISTS "SubscriptionPayment_clinicId_paidAt_idx" ON "SubscriptionPayment"("clinicId", "paidAt");
CREATE INDEX IF NOT EXISTS "SubscriptionPayment_chargeId_idx" ON "SubscriptionPayment"("chargeId");
CREATE INDEX IF NOT EXISTS "SuperAdminAuditLog_clinicId_createdAt_idx" ON "SuperAdminAuditLog"("clinicId", "createdAt");
CREATE INDEX IF NOT EXISTS "SuperAdminAuditLog_createdAt_idx" ON "SuperAdminAuditLog"("createdAt");

DO $$ BEGIN
  ALTER TABLE "SubscriptionCharge" ADD CONSTRAINT "SubscriptionCharge_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "SubscriptionCharge"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SuperAdminAuditLog" ADD CONSTRAINT "SuperAdminAuditLog_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

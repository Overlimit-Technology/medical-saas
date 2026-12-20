-- 3.1: capa de pagos. Solo agrega columnas y tablas.
ALTER TABLE "CashRegister" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'MANUAL';

CREATE TABLE IF NOT EXISTS "PaymentConnection" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "accountId" TEXT,
    "accountLabel" TEXT,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "publicKey" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "liveMode" BOOLEAN NOT NULL DEFAULT true,
    "lastError" TEXT,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentConnection_clinicId_provider_key" ON "PaymentConnection"("clinicId", "provider");

CREATE TABLE IF NOT EXISTS "Payment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "connectionId" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'ONLINE',
    "purpose" TEXT NOT NULL DEFAULT 'DEBT',
    "saleId" TEXT,
    "appointmentId" TEXT,
    "patientId" TEXT,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'CLP',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL DEFAULT '',
    "externalId" TEXT,
    "externalPaymentId" TEXT,
    "checkoutUrl" TEXT,
    "returnUrl" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "refundedAmount" INTEGER NOT NULL DEFAULT 0,
    "methodDetail" TEXT,
    "last4" TEXT,
    "authCode" TEXT,
    "expiresAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "salePaymentId" TEXT,
    "receiptSentAt" TIMESTAMP(3),
    "duplicateOfId" TEXT,
    "duplicateReviewedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_provider_externalPaymentId_key" ON "Payment"("provider", "externalPaymentId");
CREATE INDEX IF NOT EXISTS "Payment_clinicId_status_idx" ON "Payment"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "Payment_saleId_idx" ON "Payment"("saleId");
CREATE INDEX IF NOT EXISTS "Payment_appointmentId_idx" ON "Payment"("appointmentId");
CREATE INDEX IF NOT EXISTS "Payment_clinicId_patientId_createdAt_idx" ON "Payment"("clinicId", "patientId", "createdAt");

CREATE TABLE IF NOT EXISTS "PaymentEvent" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentEvent_providerEventId_key" ON "PaymentEvent"("providerEventId");
CREATE INDEX IF NOT EXISTS "PaymentEvent_paymentId_idx" ON "PaymentEvent"("paymentId");
DO $$ BEGIN
  ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "PaymentRefundRecord" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "externalRefundId" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "cashRefundId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentRefundRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PaymentRefundRecord_paymentId_idx" ON "PaymentRefundRecord"("paymentId");
DO $$ BEGIN
  ALTER TABLE "PaymentRefundRecord" ADD CONSTRAINT "PaymentRefundRecord_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

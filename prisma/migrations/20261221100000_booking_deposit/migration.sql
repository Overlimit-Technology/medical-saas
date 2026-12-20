-- 3.2 · Abono al reservar (aditiva).
ALTER TABLE "Treatment" ADD COLUMN IF NOT EXISTS "depositMode" TEXT;
ALTER TABLE "Treatment" ADD COLUMN IF NOT EXISTS "depositValue" INTEGER;
ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "depositHoldMinutes" INTEGER;
CREATE INDEX IF NOT EXISTS "Payment_purpose_status_expiresAt_idx" ON "Payment"("purpose", "status", "expiresAt");

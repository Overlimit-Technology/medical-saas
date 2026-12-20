-- 2.4: cupo mensual de WhatsApp por sede y opcion de cobro por mensaje extra. Solo agrega.
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "whatsappOverageEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "WhatsAppUsage" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "included" INTEGER NOT NULL DEFAULT 0,
    "alert80At" TIMESTAMP(3),
    "alert100At" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppUsage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppUsage_clinicId_period_key" ON "WhatsAppUsage"("clinicId", "period");
CREATE INDEX IF NOT EXISTS "WhatsAppUsage_period_idx" ON "WhatsAppUsage"("period");

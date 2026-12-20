-- 2.3: varios numeros de WhatsApp por sede (nombre y numero por defecto) y precio aceptado de canales con costo.
-- Solo agrega columnas: no cambia ni borra datos.
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "label" TEXT;
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "monthlyFeeClp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "feeAcceptedAt" TIMESTAMP(3);
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "feeAcceptedByUserId" TEXT;

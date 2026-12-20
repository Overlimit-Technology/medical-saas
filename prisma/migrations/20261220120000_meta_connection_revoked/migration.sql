-- 2.1: conexión de Meta cortada desde Meta (aditiva).
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "revokedAt" TIMESTAMP(3);
ALTER TABLE "MetaConnection" ADD COLUMN IF NOT EXISTS "revokedReason" TEXT;

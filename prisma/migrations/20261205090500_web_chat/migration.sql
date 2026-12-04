-- Chat del sitio web de la clínica (canal WEB de Mensajes) (aditiva).
CREATE TABLE IF NOT EXISTS "WebChatSettings" (
    "clinicId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "publicKey" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Escríbenos',
    "greeting" TEXT NOT NULL DEFAULT 'Hola, ¿en qué te podemos ayudar?',
    "color" TEXT NOT NULL DEFAULT '#0f8f9c',
    "allowedOrigins" JSONB NOT NULL DEFAULT '[]',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WebChatSettings_pkey" PRIMARY KEY ("clinicId")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WebChatSettings_publicKey_key" ON "WebChatSettings"("publicKey");

CREATE TABLE IF NOT EXISTS "WebChatVisitor" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "consentIp" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebChatVisitor_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WebChatVisitor_tokenHash_key" ON "WebChatVisitor"("tokenHash");
CREATE INDEX IF NOT EXISTS "WebChatVisitor_clinicId_createdAt_idx" ON "WebChatVisitor"("clinicId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "WebChatSettings" ADD CONSTRAINT "WebChatSettings_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WebChatVisitor" ADD CONSTRAINT "WebChatVisitor_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

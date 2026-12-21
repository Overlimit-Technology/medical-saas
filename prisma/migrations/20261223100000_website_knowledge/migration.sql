-- F-074: texto del sitio web de la sede para la IA. Solo agrega columnas opcionales; no toca datos.
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "websiteKnowledge" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "websiteKnowledgeUrl" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "websiteKnowledgeAt" TIMESTAMP(3);

-- Consentimiento por canal para interesados (aditiva: columna nueva, sin tocar datos).
ALTER TABLE "CrmLead" ADD COLUMN IF NOT EXISTS "channelConsent" JSONB;

-- Campañas del CRM (WhatsApp, correo, Meta Ads, Google Ads). Tabla nueva: no toca datos existentes.
CREATE TABLE IF NOT EXISTS "CrmCampaign" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "objective" TEXT NOT NULL DEFAULT 'agendar',
  "channel" TEXT NOT NULL,
  "segment" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "message" TEXT NOT NULL DEFAULT '',
  "imageUrl" TEXT,
  "ctaLabel" TEXT,
  "ctaUrl" TEXT,
  "budget" INTEGER,
  "spent" INTEGER,
  "sent" INTEGER NOT NULL DEFAULT 0,
  "opened" INTEGER NOT NULL DEFAULT 0,
  "replies" INTEGER NOT NULL DEFAULT 0,
  "appointments" INTEGER NOT NULL DEFAULT 0,
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  "leads" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CrmCampaign_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CrmCampaign_clinicId_status_idx" ON "CrmCampaign"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "CrmCampaign_clinicId_channel_idx" ON "CrmCampaign"("clinicId", "channel");
DO $$ BEGIN
  ALTER TABLE "CrmCampaign" ADD CONSTRAINT "CrmCampaign_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

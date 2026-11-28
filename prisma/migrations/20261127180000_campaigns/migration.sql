-- AlterTable
ALTER TABLE "ClinicEvent" ADD COLUMN     "campaignId" TEXT;

-- AlterTable
ALTER TABLE "ClinicPromotion" ADD COLUMN     "campaignId" TEXT;

-- CreateTable
CREATE TABLE "ClinicCampaign" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "goal" TEXT NOT NULL DEFAULT '',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "budget" INTEGER,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicPageView" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "eventId" TEXT,
    "promotionId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'view',
    "source" TEXT,
    "visitorKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicPageView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClinicCampaign_clinicId_archived_createdAt_idx" ON "ClinicCampaign"("clinicId", "archived", "createdAt");

-- CreateIndex
CREATE INDEX "ClinicPageView_eventId_kind_idx" ON "ClinicPageView"("eventId", "kind");

-- CreateIndex
CREATE INDEX "ClinicPageView_promotionId_kind_idx" ON "ClinicPageView"("promotionId", "kind");

-- CreateIndex
CREATE INDEX "ClinicPageView_clinicId_createdAt_idx" ON "ClinicPageView"("clinicId", "createdAt");

-- CreateIndex
CREATE INDEX "ClinicEvent_campaignId_idx" ON "ClinicEvent"("campaignId");

-- CreateIndex
CREATE INDEX "ClinicPromotion_campaignId_idx" ON "ClinicPromotion"("campaignId");

-- AddForeignKey
ALTER TABLE "ClinicEvent" ADD CONSTRAINT "ClinicEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ClinicCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPromotion" ADD CONSTRAINT "ClinicPromotion_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ClinicCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicCampaign" ADD CONSTRAINT "ClinicCampaign_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicCampaign" ADD CONSTRAINT "ClinicCampaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPageView" ADD CONSTRAINT "ClinicPageView_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPageView" ADD CONSTRAINT "ClinicPageView_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "ClinicEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPageView" ADD CONSTRAINT "ClinicPageView_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "ClinicPromotion"("id") ON DELETE CASCADE ON UPDATE CASCADE;


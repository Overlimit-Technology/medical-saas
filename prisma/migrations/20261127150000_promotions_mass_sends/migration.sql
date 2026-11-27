-- CreateEnum
CREATE TYPE "MassSendStatus" AS ENUM ('SENDING', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MassSendRecipientStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "ClinicSettings" ADD COLUMN     "massMessagingEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClinicPromotion" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "coverUrl" TEXT,
    "highlight" TEXT,
    "validUntil" TIMESTAMP(3),
    "ctaUrl" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicPromotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MassSend" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "eventId" TEXT,
    "promotionId" TEXT,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" "MassSendStatus" NOT NULL DEFAULT 'SENDING',
    "total" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "MassSend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MassSendRecipient" (
    "id" TEXT NOT NULL,
    "sendId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" "MassSendRecipientStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "claimedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "MassSendRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPromotion_slug_key" ON "ClinicPromotion"("slug");

-- CreateIndex
CREATE INDEX "ClinicPromotion_clinicId_archived_createdAt_idx" ON "ClinicPromotion"("clinicId", "archived", "createdAt");

-- CreateIndex
CREATE INDEX "MassSend_clinicId_createdAt_idx" ON "MassSend"("clinicId", "createdAt");

-- CreateIndex
CREATE INDEX "MassSend_eventId_idx" ON "MassSend"("eventId");

-- CreateIndex
CREATE INDEX "MassSend_promotionId_idx" ON "MassSend"("promotionId");

-- CreateIndex
CREATE INDEX "MassSendRecipient_sendId_status_idx" ON "MassSendRecipient"("sendId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MassSendRecipient_sendId_patientId_key" ON "MassSendRecipient"("sendId", "patientId");

-- AddForeignKey
ALTER TABLE "ClinicPromotion" ADD CONSTRAINT "ClinicPromotion_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPromotion" ADD CONSTRAINT "ClinicPromotion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSend" ADD CONSTRAINT "MassSend_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSend" ADD CONSTRAINT "MassSend_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "ClinicEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSend" ADD CONSTRAINT "MassSend_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "ClinicPromotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSend" ADD CONSTRAINT "MassSend_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSendRecipient" ADD CONSTRAINT "MassSendRecipient_sendId_fkey" FOREIGN KEY ("sendId") REFERENCES "MassSend"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MassSendRecipient" ADD CONSTRAINT "MassSendRecipient_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;


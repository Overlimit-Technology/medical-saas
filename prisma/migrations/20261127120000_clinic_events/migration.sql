-- CreateEnum
CREATE TYPE "ClinicEventLocation" AS ENUM ('CLINIC', 'OTHER');

-- CreateEnum
CREATE TYPE "ClinicEventFrequency" AS ENUM ('NONE', 'WEEKLY', 'BIWEEKLY', 'MONTHLY', 'YEARLY', 'WEEKDAYS');

-- CreateEnum
CREATE TYPE "ClinicEventStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicEventRegistrationStatus" AS ENUM ('REGISTERED', 'WAITLIST', 'CANCELLED', 'ATTENDED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "ClinicEvent" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "coverUrl" TEXT,
    "location" "ClinicEventLocation" NOT NULL,
    "boxId" TEXT,
    "locationText" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "frequency" "ClinicEventFrequency" NOT NULL DEFAULT 'NONE',
    "hostId" TEXT,
    "capacity" INTEGER,
    "status" "ClinicEventStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicEventRegistration" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "occurrenceAt" TIMESTAMP(3) NOT NULL,
    "status" "ClinicEventRegistrationStatus" NOT NULL DEFAULT 'REGISTERED',
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "run" TEXT NOT NULL,
    "runNormalized" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "patientId" TEXT,
    "leadId" TEXT,
    "communicationsConsent" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicEventRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClinicEvent_slug_key" ON "ClinicEvent"("slug");

-- CreateIndex
CREATE INDEX "ClinicEvent_clinicId_status_startAt_idx" ON "ClinicEvent"("clinicId", "status", "startAt");

-- CreateIndex
CREATE INDEX "ClinicEvent_boxId_idx" ON "ClinicEvent"("boxId");

-- CreateIndex
CREATE INDEX "ClinicEvent_hostId_idx" ON "ClinicEvent"("hostId");

-- CreateIndex
CREATE INDEX "ClinicEventRegistration_eventId_occurrenceAt_status_idx" ON "ClinicEventRegistration"("eventId", "occurrenceAt", "status");

-- CreateIndex
CREATE INDEX "ClinicEventRegistration_clinicId_patientId_idx" ON "ClinicEventRegistration"("clinicId", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicEventRegistration_eventId_occurrenceAt_runNormalized_key" ON "ClinicEventRegistration"("eventId", "occurrenceAt", "runNormalized");

-- AddForeignKey
ALTER TABLE "ClinicEvent" ADD CONSTRAINT "ClinicEvent_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEvent" ADD CONSTRAINT "ClinicEvent_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEvent" ADD CONSTRAINT "ClinicEvent_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEvent" ADD CONSTRAINT "ClinicEvent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEventRegistration" ADD CONSTRAINT "ClinicEventRegistration_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "ClinicEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEventRegistration" ADD CONSTRAINT "ClinicEventRegistration_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicEventRegistration" ADD CONSTRAINT "ClinicEventRegistration_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CrmLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;


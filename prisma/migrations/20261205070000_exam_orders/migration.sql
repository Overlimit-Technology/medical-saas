-- GC04 · Laboratorios y exámenes (aditiva).
ALTER TABLE "PatientDocument" ADD COLUMN IF NOT EXISTS "category" TEXT;

DO $$ BEGIN
  CREATE TYPE "ExamOrderStatus" AS ENUM ('REQUESTED', 'SENT', 'RESULT_RECEIVED', 'REVIEWED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Lab" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Lab_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Lab_clinicId_name_key" ON "Lab"("clinicId", "name");

CREATE TABLE IF NOT EXISTS "ExamCatalogItem" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "category" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExamCatalogItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExamCatalogItem_clinicId_name_key" ON "ExamCatalogItem"("clinicId", "name");

CREATE TABLE IF NOT EXISTS "ExamOrder" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "appointmentId" TEXT,
  "doctorId" TEXT NOT NULL,
  "labId" TEXT,
  "status" "ExamOrderStatus" NOT NULL DEFAULT 'REQUESTED',
  "indications" TEXT,
  "documentId" TEXT,
  "sentAt" TIMESTAMP(3),
  "sentVia" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "resultAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExamOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExamOrder_clinicId_number_key" ON "ExamOrder"("clinicId", "number");
CREATE INDEX IF NOT EXISTS "ExamOrder_clinicId_patientId_idx" ON "ExamOrder"("clinicId", "patientId");
CREATE INDEX IF NOT EXISTS "ExamOrder_clinicId_status_idx" ON "ExamOrder"("clinicId", "status");
CREATE INDEX IF NOT EXISTS "ExamOrder_doctorId_status_idx" ON "ExamOrder"("doctorId", "status");

CREATE TABLE IF NOT EXISTS "ExamOrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "catalogItemId" TEXT,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "resultedAt" TIMESTAMP(3),
  CONSTRAINT "ExamOrderItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamOrderItem_orderId_idx" ON "ExamOrderItem"("orderId");
DO $$ BEGIN
  ALTER TABLE "ExamOrderItem" ADD CONSTRAINT "ExamOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExamOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ExamResult" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "itemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "documentId" TEXT,
  "values" TEXT,
  "notes" TEXT,
  "outOfRange" BOOLEAN NOT NULL DEFAULT false,
  "patientConfirmedById" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamResult_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamResult_orderId_idx" ON "ExamResult"("orderId");
CREATE INDEX IF NOT EXISTS "ExamResult_clinicId_patientId_idx" ON "ExamResult"("clinicId", "patientId");
DO $$ BEGIN
  ALTER TABLE "ExamResult" ADD CONSTRAINT "ExamResult_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExamOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

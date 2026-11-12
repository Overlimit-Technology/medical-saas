-- Rediseño sesión 7: módulo de Tareas (decisiones.md D-96 en adelante).
-- Aditiva e idempotente: solo crea tipos, tablas, columnas, índices y llaves nuevas; no toca datos.
-- Patient.communicationsConsent queda en null para todos (= no se ha preguntado): los envíos masivos
-- no le llegan a nadie hasta registrar el consentimiento en la ficha (Ley 19.628 / 21.719).
-- Para revertir: DROP TABLE "TaskItem", "Task", "TaskRuleSetting"; DROP TYPE "TaskStatus", "TaskOrigin",
-- "TaskType", "TaskItemStatus"; ALTER TABLE "Patient" DROP COLUMN "communicationsConsent", DROP COLUMN "communicationsConsentAt".

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "TaskOrigin" AS ENUM ('MANUAL', 'AUTOMATIC');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "TaskType" AS ENUM ('CALL', 'MESSAGE', 'CHARGE', 'CONFIRM', 'RECORD', 'SIGNATURE', 'APPROVAL', 'FOLLOW_UP', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "TaskItemStatus" AS ENUM ('PENDING', 'DONE', 'SKIPPED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "communicationsConsent" BOOLEAN;
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "communicationsConsentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Task" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "type" "TaskType" NOT NULL DEFAULT 'OTHER',
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "origin" "TaskOrigin" NOT NULL DEFAULT 'MANUAL',
    "ruleKey" TEXT,
    "dedupeKey" TEXT,
    "dueAt" TIMESTAMP(3),
    "dueHasTime" BOOLEAN NOT NULL DEFAULT false,
    "assignedToUserId" TEXT,
    "assignedRole" "UserRole",
    "requiredPermission" TEXT,
    "createdById" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "closedReason" TEXT,
    "patientId" TEXT,
    "appointmentId" TEXT,
    "leadId" TEXT,
    "paymentId" TEXT,
    "clinicalVisitId" TEXT,
    "clinicalRecordId" TEXT,
    "isBatch" BOOLEAN NOT NULL DEFAULT false,
    "batchAction" TEXT,
    "batchSubject" TEXT,
    "batchMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TaskItem" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "TaskItemStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "patientId" TEXT,
    "appointmentId" TEXT,
    "leadId" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TaskRuleSetting" (
    "clinicId" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "TaskRuleSetting_pkey" PRIMARY KEY ("clinicId","ruleKey")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Task_clinicId_status_dueAt_idx" ON "Task"("clinicId", "status", "dueAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Task_clinicId_ruleKey_status_idx" ON "Task"("clinicId", "ruleKey", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Task_assignedToUserId_status_idx" ON "Task"("assignedToUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Task_clinicId_dedupeKey_key" ON "Task"("clinicId", "dedupeKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TaskItem_taskId_status_idx" ON "TaskItem"("taskId", "status");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CrmLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PaymentHistory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_clinicalVisitId_fkey" FOREIGN KEY ("clinicalVisitId") REFERENCES "ClinicalVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_clinicalRecordId_fkey" FOREIGN KEY ("clinicalRecordId") REFERENCES "ClinicalRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "TaskItem" ADD CONSTRAINT "TaskItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "TaskItem" ADD CONSTRAINT "TaskItem_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "TaskItem" ADD CONSTRAINT "TaskItem_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "TaskItem" ADD CONSTRAINT "TaskItem_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CrmLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "TaskRuleSetting" ADD CONSTRAINT "TaskRuleSetting_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "crmTags" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "LeadColumn" ADD COLUMN     "pipelineId" TEXT,
ADD COLUMN     "probability" INTEGER;

-- AlterTable
ALTER TABLE "CrmLead" ADD COLUMN     "communicationsConsent" BOOLEAN,
ADD COLUMN     "communicationsConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "collaboratorIds" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "dependsOnId" TEXT,
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "recurrence" TEXT,
ADD COLUMN     "reviewRequestedAt" TIMESTAMP(3),
ADD COLUMN     "tags" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "LeadPipeline" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadPipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskComment" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "mentions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTimeEntry" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "minutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskTimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTemplateSet" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "items" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplateSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSmartList" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'contacts',
    "filters" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmSmartList_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadPipeline_clinicId_position_idx" ON "LeadPipeline"("clinicId", "position");

-- CreateIndex
CREATE INDEX "TaskComment_taskId_createdAt_idx" ON "TaskComment"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "TaskTimeEntry_taskId_idx" ON "TaskTimeEntry"("taskId");

-- CreateIndex
CREATE INDEX "TaskTimeEntry_userId_endedAt_idx" ON "TaskTimeEntry"("userId", "endedAt");

-- CreateIndex
CREATE INDEX "TaskTemplateSet_clinicId_idx" ON "TaskTemplateSet"("clinicId");

-- CreateIndex
CREATE INDEX "CrmSmartList_clinicId_scope_idx" ON "CrmSmartList"("clinicId", "scope");

-- CreateIndex
CREATE INDEX "LeadColumn_pipelineId_position_idx" ON "LeadColumn"("pipelineId", "position");

-- AddForeignKey
ALTER TABLE "LeadPipeline" ADD CONSTRAINT "LeadPipeline_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadColumn" ADD CONSTRAINT "LeadColumn_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "LeadPipeline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTimeEntry" ADD CONSTRAINT "TaskTimeEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTimeEntry" ADD CONSTRAINT "TaskTimeEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplateSet" ADD CONSTRAINT "TaskTemplateSet_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplateSet" ADD CONSTRAINT "TaskTemplateSet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmSmartList" ADD CONSTRAINT "CrmSmartList_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmSmartList" ADD CONSTRAINT "CrmSmartList_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill (CRM fase 1): cada sede que ya tiene etapas recibe su "Embudo principal"
-- y sus etapas actuales pasan a ese embudo. No se borra ni se mueve ningún interesado.
INSERT INTO "LeadPipeline" ("id", "clinicId", "name", "position", "isDefault", "createdAt", "updatedAt")
SELECT 'lp' || replace(gen_random_uuid()::text, '-', ''), c."clinicId", 'Embudo principal', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "clinicId" FROM "LeadColumn") c;

UPDATE "LeadColumn" lc
SET "pipelineId" = lp."id"
FROM "LeadPipeline" lp
WHERE lp."clinicId" = lc."clinicId" AND lp."isDefault" = true AND lc."pipelineId" IS NULL;

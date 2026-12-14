-- AlterTable
ALTER TABLE "Resource" ADD COLUMN     "brand" TEXT,
ADD COLUMN     "maintenanceEveryDays" INTEGER,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "serialNumber" TEXT;

-- CreateTable
CREATE TABLE "ResourceMaintenance" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PREVENTIVA',
    "provider" TEXT,
    "cost" INTEGER,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResourceMaintenance_clinicId_performedAt_idx" ON "ResourceMaintenance"("clinicId", "performedAt");

-- CreateIndex
CREATE INDEX "ResourceMaintenance_resourceId_performedAt_idx" ON "ResourceMaintenance"("resourceId", "performedAt");

-- AddForeignKey
ALTER TABLE "ResourceMaintenance" ADD CONSTRAINT "ResourceMaintenance_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceMaintenance" ADD CONSTRAINT "ResourceMaintenance_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Solicitudes de tareas desde enlace público (aditiva: columna y tabla nuevas).
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "requestKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ClinicSettings_requestKey_key" ON "ClinicSettings"("requestKey");

CREATE TABLE "TaskRequest" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "requesterName" TEXT NOT NULL,
    "requesterContact" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    CONSTRAINT "TaskRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TaskRequest_clinicId_status_createdAt_idx" ON "TaskRequest"("clinicId", "status", "createdAt");
ALTER TABLE "TaskRequest" ADD CONSTRAINT "TaskRequest_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

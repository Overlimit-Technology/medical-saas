-- Rediseño fase 4. Solo agrega una tabla: reemplazos de profesional en la sala de kinesiología.
CREATE TABLE IF NOT EXISTS "SalaReplacement" (
  "id" TEXT NOT NULL,
  "clinicId" TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "assignedDoctorId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalaReplacement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SalaReplacement_appointmentId_requestedById_createdAt_idx" ON "SalaReplacement"("appointmentId", "requestedById", "createdAt");
CREATE INDEX IF NOT EXISTS "SalaReplacement_clinicId_status_createdAt_idx" ON "SalaReplacement"("clinicId", "status", "createdAt");
-- Un solo pedido pendiente por cita y persona.
CREATE UNIQUE INDEX IF NOT EXISTS "SalaReplacement_pending_key" ON "SalaReplacement"("appointmentId", "requestedById") WHERE "status" = 'PENDING';

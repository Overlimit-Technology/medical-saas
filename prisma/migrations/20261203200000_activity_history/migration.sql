-- Historial de actividades: AuditLog pasa a ser la fuente única (con sede, persona, módulo e IP).
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "clinicId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "actorId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "actorName" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "module" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "action" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "entityType" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "entityId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "summary" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "ip" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "userAgent" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "security" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "AuditLog_clinicId_occurredAt_idx" ON "AuditLog"("clinicId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditLog_clinicId_module_occurredAt_idx" ON "AuditLog"("clinicId", "module", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditLog_clinicId_actorId_occurredAt_idx" ON "AuditLog"("clinicId", "actorId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditLog_actorId_ip_idx" ON "AuditLog"("actorId", "ip");

-- Inicio del CRM editable, por persona y sede.
ALTER TABLE "ClinicMembership" ADD COLUMN IF NOT EXISTS "crmDashboardLayout" JSONB;

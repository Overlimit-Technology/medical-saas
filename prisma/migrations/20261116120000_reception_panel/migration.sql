-- Centro de operaciones de recepción (docs/rediseno/recepcion-caja-pos.md), paso 1.
-- Aditiva e idempotente: solo agrega columnas opcionales; no toca datos.
--   Appointment.calledAt / inAttentionAt: el profesional llamó al paciente / lo hizo pasar.
--   ClinicMembership.receptionLayout: panel de inicio de cada persona en cada sede.
--   ClinicSettings.receptionDefaultLayout: panel por defecto que define el Administrador.
--   Task.priority: LOW | NORMAL | HIGH.
-- Para revertir: ALTER TABLE ... DROP COLUMN de cada una.
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "calledAt" TIMESTAMP(3);
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "inAttentionAt" TIMESTAMP(3);
ALTER TABLE "ClinicMembership" ADD COLUMN IF NOT EXISTS "receptionLayout" JSONB;
ALTER TABLE "ClinicSettings" ADD COLUMN IF NOT EXISTS "receptionDefaultLayout" JSONB;
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'NORMAL';

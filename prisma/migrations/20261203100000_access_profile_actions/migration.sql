-- Acciones por módulo (ver, crear, editar, eliminar, exportar) en perfiles y personas. Aditiva: columnas nuevas, null = comportamiento actual.
ALTER TABLE "AccessProfile" ADD COLUMN IF NOT EXISTS "actions" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "actions" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "customAccess" BOOLEAN NOT NULL DEFAULT false;

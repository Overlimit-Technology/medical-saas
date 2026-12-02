-- Campos personalizados de Contactos (D-181). Aditiva.
ALTER TABLE "CrmLead" ADD COLUMN "customFields" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Patient" ADD COLUMN "crmFields" JSONB NOT NULL DEFAULT '{}';
CREATE TABLE "CrmCustomField" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clinicId" TEXT NOT NULL REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'text',
  "options" JSONB NOT NULL DEFAULT '[]',
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CrmCustomField_clinicId_key_key" ON "CrmCustomField"("clinicId", "key");

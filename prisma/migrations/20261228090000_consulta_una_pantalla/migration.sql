-- Consulta en una sola pantalla. Solo agrega columnas.
-- Lo acordado para después (próximo control, sesiones, derivación) se guarda cifrado mientras se atiende.
ALTER TABLE "ClinicalVisit" ADD COLUMN "closureDraft" TEXT;
-- Datos de la ficha que pide el Decreto 41: ocupación, sistema de salud y representante legal.
ALTER TABLE "Patient" ADD COLUMN "occupation" TEXT;
ALTER TABLE "Patient" ADD COLUMN "healthInsurance" TEXT;
ALTER TABLE "Patient" ADD COLUMN "legalGuardianName" TEXT;
ALTER TABLE "Patient" ADD COLUMN "legalGuardianRun" TEXT;

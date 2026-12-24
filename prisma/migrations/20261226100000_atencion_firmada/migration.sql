-- Consulta firmada: cuándo y quién la firmó, y la copia del documento tal como quedó (cifrada).
-- Solo agrega columnas. Las atenciones firmadas antes quedan sin copia y se siguen leyendo desde sus registros.
ALTER TABLE "ClinicalVisit" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "ClinicalVisit" ADD COLUMN "closedById" TEXT;
ALTER TABLE "ClinicalVisit" ADD COLUMN "signedCopy" TEXT;

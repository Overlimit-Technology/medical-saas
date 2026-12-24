-- Configuración › Tratamientos y precios: un tratamiento ya usado se puede dejar de ofrecer sin perder el historial.
-- Solo agrega una columna: los que existen siguen ofreciéndose.
ALTER TABLE "Treatment" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

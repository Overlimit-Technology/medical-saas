-- Configuración › Días y horario: horario por día de la semana y si la sede cierra los feriados.
-- Solo agrega dos columnas. Sin horario por día guardado, todo sigue como hoy (lunes a sábado, la misma hora).
ALTER TABLE "Clinic" ADD COLUMN "weeklyHours" JSONB;
ALTER TABLE "Clinic" ADD COLUMN "closedOnHolidays" BOOLEAN NOT NULL DEFAULT true;

-- F-011 / F-017: solo agrega columnas con valor por defecto (no toca datos existentes).
ALTER TABLE "Resource" ADD COLUMN "units" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "GroupSession" ADD COLUMN "onlineBooking" BOOLEAN NOT NULL DEFAULT false;

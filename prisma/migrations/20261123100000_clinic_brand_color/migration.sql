-- Personalizacion de la clinica: color de marca (hex #RRGGBB) para botones y acentos de la app.
-- Migracion aditiva: una columna opcional; si queda vacia se usa el turquesa de Zensya.
ALTER TABLE "ClinicSettings" ADD COLUMN "brandColor" TEXT;

-- Conexion de Facebook Messenger e Instagram por sede (paginas de Facebook).
-- Migracion aditiva: solo agrega columnas opcionales a MetaConnection; no toca datos existentes.
--   pageName          nombre visible de la pagina de Facebook.
--   instagramUsername usuario (@) de la cuenta profesional de Instagram.
--   linkedPageId      pagina de Facebook por la que se gestiona la conexion (Instagram usa la pagina
--                     vinculada; no es unico porque Messenger e Instagram de la misma sede comparten pagina).
ALTER TABLE "MetaConnection" ADD COLUMN "pageName" TEXT;
ALTER TABLE "MetaConnection" ADD COLUMN "instagramUsername" TEXT;
ALTER TABLE "MetaConnection" ADD COLUMN "linkedPageId" TEXT;

CREATE INDEX "MetaConnection_linkedPageId_idx" ON "MetaConnection"("linkedPageId");

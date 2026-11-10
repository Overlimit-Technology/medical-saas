-- Metodo B: conexion de cada sede con Meta mediante Embedded Signup (ZENSYA como Tech Provider).
-- Migracion aditiva: solo crea tipos y una tabla nueva. El token de negocio se guarda cifrado
-- por la aplicacion; aqui es texto opaco.
CREATE TYPE "MetaConnectionStatus" AS ENUM ('PENDING', 'CONNECTED', 'DISCONNECTED', 'ERROR');
CREATE TYPE "MetaConnectionChannel" AS ENUM ('WHATSAPP', 'MESSENGER', 'INSTAGRAM');

CREATE TABLE "MetaConnection" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "channel" "MetaConnectionChannel" NOT NULL DEFAULT 'WHATSAPP',
    "status" "MetaConnectionStatus" NOT NULL DEFAULT 'PENDING',
    "wabaId" TEXT,
    "phoneNumberId" TEXT,
    "pageId" TEXT,
    "instagramAccountId" TEXT,
    "businessId" TEXT,
    "displayPhoneNumber" TEXT,
    "verifiedName" TEXT,
    "accessTokenEnc" TEXT,
    "twoStepPinEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "webhookSubscribed" BOOLEAN NOT NULL DEFAULT false,
    "numberRegistered" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMP(3),
    "disconnectedAt" TIMESTAMP(3),
    "connectedByUserId" TEXT,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "lastEventAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaConnection_pkey" PRIMARY KEY ("id")
);

-- Un numero, pagina o cuenta de Instagram solo puede estar en una sede (el enrutamiento del webhook depende de esto).
CREATE UNIQUE INDEX "MetaConnection_phoneNumberId_key" ON "MetaConnection"("phoneNumberId");
CREATE UNIQUE INDEX "MetaConnection_pageId_key" ON "MetaConnection"("pageId");
CREATE UNIQUE INDEX "MetaConnection_instagramAccountId_key" ON "MetaConnection"("instagramAccountId");
CREATE INDEX "MetaConnection_clinicId_status_idx" ON "MetaConnection"("clinicId", "status");
CREATE INDEX "MetaConnection_wabaId_idx" ON "MetaConnection"("wabaId");

ALTER TABLE "MetaConnection" ADD CONSTRAINT "MetaConnection_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

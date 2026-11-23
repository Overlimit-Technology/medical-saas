-- Conexion de cada sede con su propia app de Meta (WhatsApp, Messenger e Instagram).
-- Tokens y secretos se guardan cifrados por la aplicacion; aqui son texto opaco.
ALTER TABLE "ClinicSettings" ADD COLUMN "facebookPageId" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "facebookPageAccessToken" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "instagramAccountId" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "instagramAccessToken" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "instagramAppSecret" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "metaAppSecret" TEXT;

-- La URL del webhook de cada sede usa esta llave publica: /api/webhooks/meta/{metaWebhookKey}.
ALTER TABLE "ClinicSettings" ADD COLUMN "metaWebhookKey" TEXT;
ALTER TABLE "ClinicSettings" ADD COLUMN "metaWebhookVerifyToken" TEXT;

-- Diagnostico visible en Configuracion > CRM.
ALTER TABLE "ClinicSettings" ADD COLUMN "metaWebhookLastEventAt" TIMESTAMP(3);
ALTER TABLE "ClinicSettings" ADD COLUMN "metaWebhookLastError" TEXT;

CREATE UNIQUE INDEX "ClinicSettings_metaWebhookKey_key" ON "ClinicSettings"("metaWebhookKey");

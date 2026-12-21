-- F-069: el asistente de reservas con IA en el chat del sitio (apagado por defecto). Solo agrega una columna.
ALTER TABLE "WebChatSettings" ADD COLUMN IF NOT EXISTS "aiAssistant" BOOLEAN NOT NULL DEFAULT false;

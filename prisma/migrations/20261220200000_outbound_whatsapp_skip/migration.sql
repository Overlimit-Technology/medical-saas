-- 2.5: motivo por el que un aviso salio por correo y no por WhatsApp. Solo agrega.
ALTER TABLE "OutboundMessage" ADD COLUMN IF NOT EXISTS "whatsappSkipCode" TEXT;

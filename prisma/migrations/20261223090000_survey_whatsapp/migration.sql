-- F-046: la encuesta de satisfacción también sale por WhatsApp. Solo agrega un valor; no toca datos.
ALTER TYPE "SurveyChannel" ADD VALUE IF NOT EXISTS 'WHATSAPP';

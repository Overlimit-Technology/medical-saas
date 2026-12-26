import { toPlainText } from "@react-email/render";
import { deliverEmail } from "./mailer";

type SendEmailInput = {
  origin: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
};

export type SendEmailResult =
  | { ok: true; messageId?: string }
  | { ok: false; error: string };

function normalizeEmailError(detail: string) {
  const message = detail.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // sin tildes, para comparar

  if (
    message.includes("invalid login") ||
    message.includes("username and password not accepted") ||
    message.includes("badcredentials") ||
    message.includes("eauth")
  ) {
    return "No se pudo autenticar el correo saliente. Revisa GMAIL_USER y APP_PASSWORD_GMAIL.";
  }

  if (message.includes("econnrefused") || message.includes("connection refused")) {
    return "El servidor de correo rechazó la conexión.";
  }

  if (message.includes("etimedout") || message.includes("timeout")) {
    return "El servidor de correo no respondió a tiempo.";
  }

  if (message.includes("datos invalidos") || message.includes("se requieren")) {
    return "Los datos del correo son inválidos.";
  }

  return "No se pudo enviar el correo.";
}

/**
 * Envia un correo directamente desde el servidor (sin pasar por una ruta HTTP).
 * `origin` se conserva por compatibilidad con quienes ya lo pasan, pero ya no se usa.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  try {
    const info = await deliverEmail({
      to: input.to,
      subject: input.subject,
      // Si solo hay HTML, se agrega la version de texto plano (mejor entrega y accesibilidad).
      text: input.text ?? (input.html ? toPlainText(input.html) : undefined),
      html: input.html,
    });

    return { ok: true, messageId: info.messageId };
  } catch (error) {
    return {
      ok: false,
      error: normalizeEmailError(error instanceof Error ? error.message : "No se pudo enviar el correo."),
    };
  }
}

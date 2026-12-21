import { sendEmail } from "@/server/notifications/email";

/**
 * Correo de los envíos masivos. Con RESEND_API_KEY sale por Resend (mejor entrega, remitente con el
 * nombre de la clínica y baja en un clic). Sin esa clave sale por la cuenta de Gmail de siempre,
 * con un tope por envío para no arriesgar la cuenta.
 */

export type BulkProvider = "resend" | "gmail";

export const GMAIL_MAX_RECIPIENTS = 100;
const RESEND_MAX_RECIPIENTS = 2000;

export const bulkProvider = (): BulkProvider => (process.env.RESEND_API_KEY?.trim() ? "resend" : "gmail");
export const maxRecipients = (provider: BulkProvider) => (provider === "resend" ? RESEND_MAX_RECIPIENTS : GMAIL_MAX_RECIPIENTS);
/** Pausa entre correos: Resend acepta 2 por segundo; a Gmail tampoco conviene apurarlo. */
export const pauseMs = (provider: BulkProvider) => (provider === "resend" ? 550 : 300);

export async function sendBulkEmail(input: {
  provider: BulkProvider;
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName: string;
  replyTo?: string | null;
  unsubscribeUrl: string;
}) {
  // Modo de prueba (MAIL_DRY_RUN=1): nada sale, tampoco por Resend; el correo queda en `.email-outbox/`.
  if (input.provider === "resend" && process.env.MAIL_DRY_RUN !== "1") {
    const address = process.env.RESEND_FROM_EMAIL?.trim() || "novedades@zensya.cl";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${input.fromName.replace(/[<>"]/g, "").trim() || "Zensya"} <${address}>`,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        headers: { "List-Unsubscribe": `<${input.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(body?.message ?? `Resend respondió ${res.status}.`);
    }
    return;
  }

  const result = await sendEmail({ origin: "", to: input.to, subject: input.subject, html: input.html, text: input.text });
  if (!result.ok) throw new Error(result.error);
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { renderManualEmail } from "@/emails/render";
import { deliverEmail } from "@/server/notifications/mailer";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { apiError } from "@/server/http/apiError";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    to: z.string().email().max(200),
    subject: z.string().min(1).max(200),
    text: z.string().max(20000).optional(),
    html: z.string().max(100000).optional(),
  })
  .refine((value) => Boolean(value.text || value.html), {
    message: "Se requieren: to, subject y (text o html)",
  });

// Límite por usuario: esta ruta usa la cuenta de correo de la plataforma. Compartido entre instancias.
function isRateLimited(userId: string) {
  return isRateLimitedShared(`email-send:${userId}`, 60_000, 10);
}

/**
 * Envio manual de correos. Requiere sesion de ADMIN.
 * El resto del sistema envia correos llamando directamente a `sendEmail` (sin pasar por HTTP).
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    if (await isRateLimited(session.userId)) {
      return NextResponse.json({ message: "Demasiadas solicitudes", error: "Espera un minuto." }, { status: 429 });
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { message: "Datos invalidos", error: parsed.error.issues[0]?.message ?? "Datos invalidos." },
        { status: 400 }
      );
    }

    // El mensaje del ADMIN se envuelve en el layout comun (HTML saneado + version de texto plano).
    const rendered = await renderManualEmail(parsed.data);
    const info = await deliverEmail({ to: parsed.data.to, subject: parsed.data.subject, html: rendered.html, text: rendered.text });
    return NextResponse.json({ ok: true, message: "Correo enviado exitosamente", messageId: info.messageId });
  } catch (error) {
    // Sin sesión o sin permiso: 401/403 con apiError. Una falla del servidor de correo no se muestra tal cual.
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (/no autorizado|acceso denegado|clinica no seleccionada|cambiar tu contrasena/.test(message)) return apiError(error, "No se pudo enviar el correo.");
    await reportError(error, { source: "api", route: "/api/email/send", status: 500 });
    return NextResponse.json({ ok: false, message: "Error al enviar correo", error: "No se pudo enviar el correo. Ya quedó registrado para revisarlo." }, { status: 500 });
  }
}

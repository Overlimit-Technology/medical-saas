import * as React from "react";
import { prisma } from "@/lib/prisma";
import { renderEmail } from "@/emails/render";
import { PLATFORM_NOTICE_SUBJECTS, PlatformNoticeEmail, type PlatformNoticeVariant } from "@/emails/PlatformNoticeEmail";
import type { DetailRow } from "@/emails/parts";
import { sendEmail, type SendEmailResult } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import type { EmailDeliveryStatus } from "./dto";

// Correos de Zensya a sus clientes (recordatorio, comprobante, aviso de suspension) y bienvenida al crear un cliente.
// Con MAIL_DRY_RUN=1 no se envia nada: el correo queda en .email-outbox/ y el estado es SIMULADO.

export type EmailOutcome = { status: EmailDeliveryStatus; error: string | null; to: string[] };

/** ENVIADO si se envio de verdad, SIMULADO si fue en modo de prueba, FALLIDO si no se pudo. */
export function deliveryStatus(result: SendEmailResult): EmailDeliveryStatus {
  if (!result.ok) return "FALLIDO";
  return result.messageId?.startsWith("dry-run-") ? "SIMULADO" : "ENVIADO";
}

const NO_RECIPIENT = "La sede no tiene correo de administrador";

/** Destinatarios: administradores activos de la sede; si no hay, el correo de la sede. */
export async function resolveClinicAdminRecipients(clinicId: string): Promise<{ emails: string[]; name: string | null; clinicName: string }> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: {
      name: true,
      email: true,
      memberships: {
        where: { status: "ACTIVE", user: { role: "ADMIN", status: "ACTIVE", isSuperAdmin: false } },
        select: { user: { select: { email: true, profile: { select: { firstName: true } } } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!clinic) return { emails: [], name: null, clinicName: "" };
  const admins = clinic.memberships.map((m) => m.user);
  if (admins.length) {
    return { emails: admins.map((a) => a.email), name: admins.length === 1 ? admins[0].profile?.firstName ?? null : null, clinicName: clinic.name };
  }
  return { emails: clinic.email ? [clinic.email] : [], name: null, clinicName: clinic.name };
}

export async function sendPlatformNotice(input: {
  clinicId: string;
  variant: PlatformNoticeVariant;
  details: DetailRow[];
  note?: string | null;
}): Promise<EmailOutcome> {
  try {
    const recipients = await resolveClinicAdminRecipients(input.clinicId);
    if (!recipients.emails.length) return { status: "FALLIDO", error: NO_RECIPIENT, to: [] };

    const { html, text } = await renderEmail(
      React.createElement(PlatformNoticeEmail, {
        variant: input.variant,
        clinicName: recipients.clinicName,
        recipientName: recipients.name,
        details: input.details,
        note: input.note ?? null,
      })
    );
    const subject = PLATFORM_NOTICE_SUBJECTS[input.variant](recipients.clinicName);

    let worst: EmailDeliveryStatus | null = null;
    let error: string | null = null;
    for (const to of recipients.emails) {
      const result = await sendEmail({ origin: "", to, subject, html, text });
      const status = deliveryStatus(result);
      if (!result.ok) error = result.error;
      // Si alguno falla, el resultado es FALLIDO; si todos fueron simulados, SIMULADO.
      if (status === "FALLIDO" || worst === null || (worst === "ENVIADO" && status === "SIMULADO")) worst = status;
    }
    return { status: worst ?? "FALLIDO", error, to: recipients.emails };
  } catch (err) {
    console.error("[gestion] no se pudo enviar el aviso:", err instanceof Error ? err.message : err);
    return { status: "FALLIDO", error: "No se pudo enviar el correo.", to: [] };
  }
}

/** Bienvenida al administrador inicial de un cliente nuevo (plantilla USER_WELCOME con clave temporal). */
export async function sendClientWelcomeEmail(input: {
  origin: string;
  clinicId: string;
  clinicName: string;
  adminEmail: string;
  adminName: string;
  temporaryPassword: string;
}): Promise<EmailOutcome> {
  try {
    const tpl = await resolveEmailTemplate(
      input.clinicId,
      "USER_WELCOME",
      {
        name: input.adminName,
        email: input.adminEmail,
        password: input.temporaryPassword,
        clinics: input.clinicName,
        clinicName: input.clinicName,
      },
      { clinicName: input.clinicName, cta: input.origin ? { url: `${input.origin}/login`, label: "Iniciar sesion" } : undefined }
    );
    if (!tpl.enabled) return { status: "FALLIDO", error: "La plantilla de bienvenida esta desactivada.", to: [] };
    const result = await sendEmail({ origin: input.origin, to: input.adminEmail, subject: tpl.subject, html: tpl.body, text: tpl.text });
    return { status: deliveryStatus(result), error: result.ok ? null : result.error, to: [input.adminEmail] };
  } catch (err) {
    console.error("[gestion] no se pudo enviar la bienvenida:", err instanceof Error ? err.message : err);
    return { status: "FALLIDO", error: "No se pudo enviar el correo de bienvenida.", to: [] };
  }
}

const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
export const formatClp = (amount: number) => clp.format(amount);

export function formatChileDate(date: Date): string {
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long", year: "numeric" }).format(date);
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
  CASH: "Efectivo",
  OTHER: "Otro",
};

export const SUSPENSION_REASON_LABELS: Record<string, string> = {
  FALTA_PAGO: "Falta de pago",
  SOLICITUD_CLIENTE: "Solicitud del cliente",
  USO_INDEBIDO: "Uso indebido",
  OTRO: "Otro",
};

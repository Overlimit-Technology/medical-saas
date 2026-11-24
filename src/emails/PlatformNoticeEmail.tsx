import * as React from "react";
import { EmailLayout } from "./EmailLayout";
import { Callout, DetailsCard, EmailParagraph, EmailTitle, type DetailRow } from "./parts";

// Correos de Zensya a sus clientes (las clinicas): recordatorio de pago, comprobante y aviso de suspension.
// No son personalizables por la sede. React escapa todos los textos.

export type PlatformNoticeVariant = "recordatorio" | "comprobante" | "suspension";

export type PlatformNoticeEmailProps = {
  variant: PlatformNoticeVariant;
  clinicName: string;
  /** Nombre del administrador, si se conoce. */
  recipientName?: string | null;
  /** Filas de detalle: periodo, monto, vencimiento, metodo… ya formateadas. */
  details: DetailRow[];
  /** Nota opcional (p. ej. motivo de la suspension). */
  note?: string | null;
};

const COPY: Record<PlatformNoticeVariant, { title: string; preview: (clinic: string) => string; intro: string; outro: string }> = {
  recordatorio: {
    title: "Recordatorio de pago",
    preview: (clinic) => `Recordatorio de pago de la suscripción de ${clinic}`,
    intro: "Te recordamos que tienes un cobro pendiente de tu suscripción a Zensya.",
    outro: "Si ya realizaste el pago, puedes ignorar este mensaje. Ante cualquier duda, responde este correo.",
  },
  comprobante: {
    title: "Comprobante de pago",
    preview: (clinic) => `Recibimos el pago de la suscripción de ${clinic}`,
    intro: "Registramos el pago de tu suscripción a Zensya. Gracias.",
    outro: "Guarda este correo como comprobante.",
  },
  suspension: {
    title: "Acceso suspendido",
    preview: (clinic) => `El acceso de ${clinic} a Zensya fue suspendido`,
    intro: "El acceso de tu equipo a Zensya fue suspendido. Los datos de tus pacientes se conservan intactos.",
    outro: "Escríbenos respondiendo este correo para reactivar el acceso.",
  },
};

export function PlatformNoticeEmail({ variant, clinicName, recipientName, details, note }: PlatformNoticeEmailProps) {
  const copy = COPY[variant];
  return (
    <EmailLayout previewText={copy.preview(clinicName)} clinicName={clinicName} footerNote="Equipo Zensya">
      <EmailTitle>{copy.title}</EmailTitle>
      <EmailParagraph>Hola{recipientName ? ` ${recipientName}` : ""},</EmailParagraph>
      <EmailParagraph>{copy.intro}</EmailParagraph>
      {details.length ? <DetailsCard rows={details} /> : null}
      {note ? <Callout>{note}</Callout> : null}
      <EmailParagraph>{copy.outro}</EmailParagraph>
      <EmailParagraph>Equipo Zensya</EmailParagraph>
    </EmailLayout>
  );
}

export const PLATFORM_NOTICE_SUBJECTS: Record<PlatformNoticeVariant, (clinicName: string) => string> = {
  recordatorio: (clinic) => `Recordatorio de pago: suscripción de ${clinic}`,
  comprobante: (clinic) => `Comprobante de pago: suscripción de ${clinic}`,
  suspension: (clinic) => `Acceso suspendido: ${clinic}`,
};

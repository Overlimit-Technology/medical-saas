import * as React from "react";
import { Section } from "@react-email/components";
import type { EmailTemplateType } from "@/domain/clinic-settings/entities/EmailTemplate";
import { EmailLayout } from "./EmailLayout";
import { Callout, CtaButton, DetailsCard, EmailParagraph, EmailTitle } from "./parts";
import { parsePlainBody, type TemplateContent } from "./templateContent";
import { emailTheme as t } from "./theme";

type TypeConfig = { title: string; preview: string; footerNote?: string };

/** Titulo y vista previa de cada tipo de correo editable por la clínica. */
export const TEMPLATE_EMAIL_CONFIG: Record<EmailTemplateType, TypeConfig> = {
  APPOINTMENT_CONFIRMATION: { title: "Tu cita fue agendada", preview: "Los datos de tu cita ya están confirmados." },
  APPOINTMENT_REMINDER: { title: "Recordatorio de tu cita", preview: "Revisa el día, la hora y con quién es." },
  APPOINTMENT_CANCELLATION: { title: "Tu cita fue cancelada", preview: "Tu cita fue cancelada por la clínica." },
  PATIENT_WELCOME: { title: "Te damos la bienvenida", preview: "Tu registro como paciente fue creado." },
  USER_WELCOME: {
    title: "Tu cuenta fue creada",
    preview: "Ya puedes ingresar con tu contraseña temporal.",
    footerNote: "Por seguridad, nunca compartas tu contraseña y cámbiala al ingresar por primera vez.",
  },
  PAYMENT_UPDATE: { title: "Actualización de tu tratamiento", preview: "Se actualizó el estado de tu pago." },
  PROFESSIONAL_PAYOUT: { title: "Resumen de liquidación", preview: "Tu resumen de liquidación mensual." },
  INTERNAL_ALERT: {
    title: "Alerta interna",
    preview: "Se generó una alerta interna en el sistema.",
    footerNote: "Mensaje solo para usuarios internos del sistema.",
  },
  SATISFACTION_SURVEY: { title: "¿Cómo fue tu atención?", preview: "Cuéntanos cómo te fue. Son dos preguntas." },
};

export type TemplateEmailProps = {
  eventType: EmailTemplateType;
  content: TemplateContent;
  clinicName?: string;
  /** Boton opcional (URL http/https). */
  cta?: { url: string; label: string };
};

/**
 * Renderiza el cuerpo (plantilla por defecto o editada por la clínica) dentro del layout comun.
 * Cuerpo HTML: variables ya escapadas. Cuerpo de texto: React escapa al renderizar.
 */
export function TemplateEmail({ eventType, content, clinicName, cta }: TemplateEmailProps) {
  const config = TEMPLATE_EMAIL_CONFIG[eventType];

  return (
    <EmailLayout previewText={config.preview} clinicName={clinicName} footerNote={config.footerNote}>
      <EmailTitle>{config.title}</EmailTitle>
      {content.format === "html" ? (
        <Section className="em-text" style={{ margin: "0 0 16px", fontSize: 15, lineHeight: "24px", color: t.text, fontFamily: t.font }}>
          <div dangerouslySetInnerHTML={{ __html: content.body }} />
        </Section>
      ) : (
        parsePlainBody(content.body).map((block, i) =>
          block.kind === "details" ? (
            <DetailsCard
              key={i}
              rows={block.rows.map((row) => ({
                ...row,
                mono: /contraseña|clave|password/i.test(row.label),
              }))}
            />
          ) : (
            <EmailParagraph key={i}>
              {block.lines.map((line, j) => (
                <React.Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  {line}
                </React.Fragment>
              ))}
            </EmailParagraph>
          ),
        )
      )}
      {cta ? <CtaButton href={cta.url}>{cta.label}</CtaButton> : null}
      {eventType === "USER_WELCOME" ? (
        <Callout>Si no esperabas este correo, ignóralo y avísale a tu clínica.</Callout>
      ) : null}
    </EmailLayout>
  );
}

/** Un componente por tipo de correo editable (mismo layout; titulo, vista previa y pie propios). */
type PerTypeProps = Omit<TemplateEmailProps, "eventType">;
export const AppointmentConfirmationEmail = (p: PerTypeProps) => <TemplateEmail eventType="APPOINTMENT_CONFIRMATION" {...p} />;
export const AppointmentReminderEmail = (p: PerTypeProps) => <TemplateEmail eventType="APPOINTMENT_REMINDER" {...p} />;
export const AppointmentCancellationEmail = (p: PerTypeProps) => <TemplateEmail eventType="APPOINTMENT_CANCELLATION" {...p} />;
export const PatientWelcomeEmail = (p: PerTypeProps) => <TemplateEmail eventType="PATIENT_WELCOME" {...p} />;
export const UserWelcomeEmail = (p: PerTypeProps) => <TemplateEmail eventType="USER_WELCOME" {...p} />;
export const PaymentUpdateEmail = (p: PerTypeProps) => <TemplateEmail eventType="PAYMENT_UPDATE" {...p} />;
export const InternalAlertEmail = (p: PerTypeProps) => <TemplateEmail eventType="INTERNAL_ALERT" {...p} />;

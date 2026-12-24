export const EMAIL_TEMPLATE_TYPES = [
  "APPOINTMENT_CONFIRMATION",
  "APPOINTMENT_REMINDER",
  "APPOINTMENT_CANCELLATION",
  "PATIENT_WELCOME",
  "USER_WELCOME",
  "PAYMENT_UPDATE",
  "PROFESSIONAL_PAYOUT",
  "INTERNAL_ALERT",
  "SATISFACTION_SURVEY",
] as const;

export type EmailTemplateType = (typeof EMAIL_TEMPLATE_TYPES)[number];

export type EmailTemplate = {
  id: string;
  eventType: EmailTemplateType;
  subject: string;
  body: string;
  enabled: boolean;
};

export type EmailTemplateInput = {
  eventType: EmailTemplateType;
  subject: string;
  body: string;
  enabled: boolean;
};

export type EmailTemplateVariable = {
  key: string;
  label: string;
  example: string;
};

export const EMAIL_TEMPLATE_META: Record<
  EmailTemplateType,
  { label: string; description: string; variables: EmailTemplateVariable[] }
> = {
  APPOINTMENT_CONFIRMATION: {
    label: "Confirmación de cita",
    description: "Se envía al paciente cuando se agenda una nueva cita.",
    variables: [
      { key: "patientName", label: "Nombre del paciente", example: "Juan Pérez" },
      { key: "doctorName", label: "Nombre del profesional", example: "Dr. María López" },
      { key: "dateTime", label: "Fecha y hora", example: "15 de enero 2026, 10:30" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  APPOINTMENT_REMINDER: {
    label: "Recordatorio de cita",
    description: "Se envía antes de la cita.",
    variables: [
      { key: "patientName", label: "Nombre del paciente", example: "Juan Pérez" },
      { key: "doctorName", label: "Nombre del profesional", example: "Dr. María López" },
      { key: "dateTime", label: "Fecha y hora", example: "15 de enero 2026, 10:30" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  APPOINTMENT_CANCELLATION: {
    label: "Cancelación de cita",
    description: "Se envía al paciente cuando su cita es cancelada por la clínica.",
    variables: [
      { key: "patientName", label: "Nombre del paciente", example: "Juan Pérez" },
      { key: "doctorName", label: "Nombre del profesional", example: "Dr. María López" },
      { key: "dateTime", label: "Fecha y hora", example: "15 de enero 2026, 10:30" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
      { key: "reason", label: "Motivo", example: "Reagendamiento por fuerza mayor" },
    ],
  },
  PATIENT_WELCOME: {
    label: "Bienvenida paciente",
    description: "Se envía al paciente cuando es registrado en el sistema.",
    variables: [
      { key: "firstName", label: "Nombre", example: "Juan" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  USER_WELCOME: {
    label: "Bienvenida usuario",
    description: "Se envía al profesional o secretaria cuando se crea su cuenta.",
    variables: [
      { key: "name", label: "Nombre completo", example: "María López" },
      { key: "email", label: "Correo para entrar", example: "maria@clinica.cl" },
      { key: "password", label: "Contraseña provisoria", example: "abc123" },
      { key: "clinics", label: "Sedes donde trabaja", example: "Santiago, Viña del Mar" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  PAYMENT_UPDATE: {
    label: "Actualización de pago",
    description: "Se envía al paciente cuando se actualiza el estado de un tratamiento/pago.",
    variables: [
      { key: "patientName", label: "Nombre del paciente", example: "Juan Pérez" },
      { key: "treatmentName", label: "Tratamiento", example: "Ortodoncia" },
      { key: "amount", label: "Monto", example: "$150.000" },
      { key: "status", label: "Estado", example: "Pagado" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  PROFESSIONAL_PAYOUT: {
    label: "Liquidación mensual",
    description: "Se envía al profesional con el resumen de su liquidación del mes.",
    variables: [
      { key: "professionalName", label: "Nombre del profesional", example: "Dr. María López" },
      { key: "month", label: "Mes", example: "enero de 2026" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
      { key: "grossAmount", label: "Total recaudado", example: "$1.500.000" },
      { key: "clinicRetention", label: "Parte de la clínica", example: "$450.000" },
      { key: "siiRetention", label: "Retención del SII", example: "$157.500" },
      { key: "netAmount", label: "Total a pagar", example: "$892.500" },
    ],
  },
  INTERNAL_ALERT: {
    label: "Alerta interna",
    description: "Se envía al personal interno cuando ocurre un evento relevante.",
    variables: [
      { key: "recipientName", label: "Nombre de quien lo recibe", example: "Ana García" },
      { key: "eventType", label: "Qué pasó", example: "Cita creada" },
      { key: "message", label: "Detalle", example: "Nueva cita agendada para mañana" },
      { key: "actorLabel", label: "Quién lo hizo", example: "Administrador" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
  SATISFACTION_SURVEY: {
    label: "Encuesta de satisfacción",
    description: "Se envía al paciente el día de su atención, solo si aceptó recibir comunicaciones. El botón del correo abre la encuesta.",
    variables: [
      { key: "patientName", label: "Nombre del paciente", example: "Juan Pérez" },
      { key: "doctorName", label: "Nombre del profesional", example: "Dr. María López" },
      { key: "dateTime", label: "Fecha de la atención", example: "15 de enero 2026" },
      { key: "clinicName", label: "Nombre de la clínica", example: "Clínica Dental Central" },
    ],
  },
};

/** Default templates used when a clinic hasn't customized a template yet. */
export const DEFAULT_TEMPLATES: Record<EmailTemplateType, { subject: string; body: string }> = {
  APPOINTMENT_CONFIRMATION: {
    subject: "Tu cita en {{clinicName}} fue confirmada",
    body: `Hola {{patientName}},

Tu cita ha sido agendada exitosamente.

Profesional: {{doctorName}}
Fecha y hora: {{dateTime}}
Sede: {{clinicName}}

Si necesitas cancelar o reagendar, por favor contáctanos.

Saludos,
Equipo {{clinicName}}`,
  },
  APPOINTMENT_REMINDER: {
    subject: "Recordatorio de tu cita en {{clinicName}}",
    body: `Hola {{patientName}},

Te recordamos tu próxima cita.

Profesional: {{doctorName}}
Fecha y hora: {{dateTime}}
Sede: {{clinicName}}

Si no puedes asistir, por favor avísanos con anticipación.

Saludos,
Equipo {{clinicName}}`,
  },
  APPOINTMENT_CANCELLATION: {
    subject: "Tu cita fue cancelada en {{clinicName}}",
    body: `Hola {{patientName}},

Tu cita fue cancelada.

Fecha y hora cancelada: {{dateTime}}
Profesional: {{doctorName}}
Sede: {{clinicName}}
Motivo: {{reason}}

Si necesitas reagendar, contacta a la clínica.`,
  },
  PATIENT_WELCOME: {
    subject: "Bienvenido a {{clinicName}}",
    body: `Hola {{firstName}},

Tu registro como paciente fue creado correctamente en {{clinicName}}.

Si necesitas ayuda, contacta a la clínica.

Saludos,
Equipo {{clinicName}}`,
  },
  USER_WELCOME: {
    subject: "Bienvenido a {{clinicName}} - tu cuenta fue creada",
    body: `Hola {{name}},

Te damos la bienvenida.
Tu cuenta fue creada por el administrador.

Sedes asignadas: {{clinics}}
Usuario: {{email}}
Contraseña temporal: {{password}}

Por seguridad, cambia tu contraseña al iniciar sesión.`,
  },
  PAYMENT_UPDATE: {
    subject: "Estado de tu tratamiento/pago en {{clinicName}}",
    body: `Hola {{patientName}},

Se actualizó el estado de tu tratamiento.

Tratamiento: {{treatmentName}}
Monto: {{amount}}
Estado: {{status}}
Sede: {{clinicName}}

Si tienes dudas, contacta a la clínica.`,
  },
  PROFESSIONAL_PAYOUT: {
    subject: "Liquidación {{month}} - {{clinicName}}",
    body: `Hola {{professionalName}},

Te compartimos tu resumen de liquidación del mes de {{month}}.

Total recaudado: {{grossAmount}}
Retención clínica: {{clinicRetention}}
Retención SII: {{siiRetention}}
Total estimado a pagar: {{netAmount}}

Sede: {{clinicName}}`,
  },
  INTERNAL_ALERT: {
    subject: "[Alerta interna] {{eventType}}",
    body: `Hola {{recipientName}},

Se generó una alerta interna.

Sede: {{clinicName}}
Tipo: {{eventType}}
Detalle: {{message}}
Generada por: {{actorLabel}}

Este mensaje es solo para usuarios internos del sistema.`,
  },
  SATISFACTION_SURVEY: {
    subject: "¿Cómo fue tu atención en {{clinicName}}?",
    body: `Hola {{patientName}},

Gracias por atenderte con {{doctorName}} el {{dateTime}}.

Nos ayudaría mucho saber cómo te fue. Son dos preguntas y toma menos de un minuto.

Saludos,
Equipo {{clinicName}}`,
  },
};

/** El recordatorio antiguo decía «mañana» aunque saliera 2 o 3 días antes. */
const OLD_REMINDER = {
  subject: "Recuerda tu cita manana en {{clinicName}}",
  body: "Hola {{patientName}}, Te recordamos que tienes una cita programada para manana. Profesional: {{doctorName}} Fecha y hora: {{dateTime}} Sede: {{clinicName}} Si no puedes asistir, por favor avisanos con anticipacion. Saludos, Equipo {{clinicName}}",
};
const plain = (v: string) =>
  v
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** ¿La clínica escribió su propio texto? Quien guardó el nuestro tal cual (por encender o apagar) recibe siempre el vigente. */
export function isOwnText(type: EmailTemplateType, t: { subject: string; body: string }): boolean {
  const ours = type === "APPOINTMENT_REMINDER" ? [DEFAULT_TEMPLATES[type], OLD_REMINDER] : [DEFAULT_TEMPLATES[type]];
  return !ours.some((d) => plain(d.subject) === plain(t.subject) && plain(d.body) === plain(t.body));
}

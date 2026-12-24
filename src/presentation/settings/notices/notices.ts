import { DEFAULT_TEMPLATES, EMAIL_TEMPLATE_META, isOwnText, type EmailTemplate, type EmailTemplateType } from "@/domain/clinic-settings/entities/EmailTemplate";

/** Los avisos que la app envía de verdad, dichos como «cuándo le llega» y no como «plantilla». */
export type Notice = { type: EmailTemplateType; slug: string; who: "patient" | "team"; title: string; hint: string; /** Texto de WhatsApp que usa (si sale por ahí). */ whatsapp?: string; offHint?: string };

export const NOTICES: Notice[] = [
  { type: "APPOINTMENT_CONFIRMATION", slug: "hora-agendada", who: "patient", title: "Cuando agenda una hora", hint: "Le llega el día, la hora y con quién se atiende." },
  { type: "APPOINTMENT_REMINDER", slug: "recordatorio", who: "patient", title: "Antes de su cita", hint: "Un recordatorio para que confirme, cambie o cancele.", whatsapp: "recordatorio_cita" },
  { type: "APPOINTMENT_CANCELLATION", slug: "cita-cancelada", who: "patient", title: "Si la clínica cancela su cita", hint: "Le avisa y le pide contactarte para tomar otra hora." },
  { type: "PATIENT_WELCOME", slug: "bienvenida", who: "patient", title: "Cuando lo registras por primera vez", hint: "Un saludo de tu clínica." },
  { type: "SATISFACTION_SURVEY", slug: "encuesta", who: "patient", title: "Después de atenderse", hint: "Le pregunta cómo le fue. Las notas se ven en CRM › Reputación.", whatsapp: "encuesta" },
  { type: "USER_WELCOME", slug: "equipo-nuevo", who: "team", title: "Cuando agregas a alguien al equipo", hint: "Le llega su usuario y una contraseña provisoria.", offHint: "Apagado: tendrás que darle la contraseña tú." },
  { type: "PROFESSIONAL_PAYOUT", slug: "liquidacion", who: "team", title: "Cuando cierras la liquidación del mes", hint: "A cada profesional, con el detalle de su pago." },
  { type: "INTERNAL_ALERT", slug: "alertas", who: "team", title: "Cuando pasa algo importante", hint: "Una cita que cambia o se cancela, un incidente o poco espacio para archivos. También aparece en la campana." },
];

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isHtml = (t: string) => /<[a-z][\s\S]*>/i.test(t);
/** El editor trabaja con formato: el texto simple pasa a líneas. */
export const toEditor = (t: string) => (isHtml(t) ? t : escapeHtml(t).replace(/\n/g, "<br/>"));

/** El texto vigente de un aviso: el propio si la clínica lo escribió, si no el de Zensya. */
export function currentText(type: EmailTemplateType, saved: EmailTemplate | undefined) {
  const own = Boolean(saved && isOwnText(type, saved));
  const t = own ? saved! : DEFAULT_TEMPLATES[type];
  return { own, subject: t.subject, body: t.body };
}

/** Cambia cada {{dato}} por su ejemplo. `mark` lo destaca en la vista previa. */
export function withExamples(text: string, type: EmailTemplateType, mark = false) {
  return EMAIL_TEMPLATE_META[type].variables.reduce((acc, v) => acc.replaceAll(`{{${v.key}}}`, mark ? `<strong>${escapeHtml(v.example)}</strong>` : v.example), text);
}

/** En el asunto cada dato se lee con su nombre, «[Nombre de la clínica]», y se guarda como siempre. */
export const subjectToRead = (text: string, type: EmailTemplateType) =>
  EMAIL_TEMPLATE_META[type].variables.reduce((acc, v) => acc.replaceAll(`{{${v.key}}}`, `[${v.label}]`), text);
export const subjectToSave = (text: string, type: EmailTemplateType) =>
  EMAIL_TEMPLATE_META[type].variables.reduce((acc, v) => acc.replaceAll(`[${v.label}]`, `{{${v.key}}}`), text);

/** Texto fijo de WhatsApp con sus ejemplos puestos. */
export const whatsappExample = (body: string, example: string[]) => body.replace(/\{\{(\d+)\}\}/g, (_, n) => example[Number(n) - 1] ?? "");

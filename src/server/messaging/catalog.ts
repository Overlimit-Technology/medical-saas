/**
 * PS12 · Catálogo de plantillas de utilidad. Cada sede tiene su copia en `WhatsAppTemplate` con el estado de
 * aprobación en Meta; el texto es el mismo para el correo cuando WhatsApp no está disponible.
 *
 * Reglas de Meta que respeta el texto: las variables van numeradas {{1}}…{{n}}, ninguna al principio ni al final
 * del cuerpo, y la categoría es UTILITY (avisos de algo que el paciente ya pidió).
 */
export type TemplateKey =
  | "recordatorio_cita"
  | "confirmacion_cita"
  | "oferta_lista_espera"
  | "documento_disponible"
  | "encuesta"
  | "cita_cancelada"
  | "firma_consentimiento"
  | "presupuesto_enviado"
  | "enlace_pago";

/** 2.2 · Categorías de Meta. AUTHENTICATION queda en el modelo para códigos de acceso; hoy no hay plantillas de ese tipo. */
export type TemplateCategory = "UTILITY" | "AUTHENTICATION";
export const TEMPLATE_CATEGORIES: TemplateCategory[] = ["UTILITY", "AUTHENTICATION"];

/** Botones de respuesta rápida: el texto visible y la acción que dispara (ver reminderButtons.ts). */
export type QuickReplyButton = { text: string; action: "confirm" | "cancel" };

export type CatalogTemplate = {
  key: TemplateKey;
  /** Nombre en Meta (minúsculas y guiones bajos). */
  name: string;
  label: string;
  /** Transaccional: un aviso de algo que el paciente pidió (cita, documento, lista de espera). */
  transactional: boolean;
  category: TemplateCategory;
  /** Idioma con que se envía a Meta (es_CL no existe en Meta: se usa «es» con texto chileno). */
  language: string;
  buttons?: QuickReplyButton[];
  subject: string;
  body: string;
  variables: string[];
  example: string[];
};

export const TEMPLATE_CATALOG: CatalogTemplate[] = [
  {
    key: "recordatorio_cita",
    name: "zensya_recordatorio_cita",
    label: "Recordatorio de cita",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Recordatorio de tu cita",
    body: "Hola {{1}}, te recordamos tu cita en {{2}} el {{3}} a las {{4}} con {{5}}. Usa los botones para confirmar o cancelar, o cambia la hora en {{6}} si lo necesitas.",
    buttons: [
      { text: "Confirmar", action: "confirm" },
      { text: "Cancelar", action: "cancel" },
    ],
    variables: ["Nombre del paciente", "Sede", "Fecha", "Hora", "Profesional", "Enlace para confirmar"],
    example: ["Camila", "Clínica Centro", "lunes 7 de diciembre", "10:30", "Dra. Pérez", "https://app.zensya.cl/cita/abc"],
  },
  {
    key: "confirmacion_cita",
    name: "zensya_confirmacion_cita",
    label: "Confirmación de cita",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tu cita quedó agendada",
    body: "Hola {{1}}, tu cita en {{2}} quedó agendada para el {{3}} a las {{4}}. Puedes confirmarla o cancelarla con los botones, o revisarla en {{5}} cuando quieras.",
    buttons: [
      { text: "Confirmar", action: "confirm" },
      { text: "Cancelar", action: "cancel" },
    ],
    variables: ["Nombre del paciente", "Sede", "Fecha", "Hora", "Enlace a tus citas"],
    example: ["Camila", "Clínica Centro", "lunes 7 de diciembre", "10:30", "https://zensya.cl/c/abc"],
  },
  {
    key: "oferta_lista_espera",
    name: "zensya_oferta_lista_espera",
    label: "Oferta de la lista de espera",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Se liberó una hora para ti",
    body: "Hola {{1}}, se liberó una hora en {{2}} el {{3}} a las {{4}}. Si te sirve, tómala en {{5}} antes de las {{6}}. Después se ofrece a otra persona.",
    variables: ["Nombre del paciente", "Sede", "Fecha", "Hora", "Enlace para tomarla", "Hora de vencimiento"],
    example: ["Camila", "Clínica Centro", "martes 8 de diciembre", "16:00", "https://zensya.cl/o/abc", "15:30"],
  },
  {
    key: "cita_cancelada",
    name: "zensya_cita_cancelada",
    label: "Cita cancelada por la clínica",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tu cita fue cancelada",
    body: "Hola {{1}}, lamentamos avisarte que tu cita en {{2}} del {{3}} a las {{4}} fue cancelada por la clínica. Para agendar otra hora llama al {{5}} o responde este mensaje.",
    variables: ["Nombre del paciente", "Sede", "Fecha", "Hora", "Teléfono de la sede"],
    example: ["Camila", "Clínica Centro", "martes 8 de diciembre", "16:00", "+56 2 2345 6789"],
  },
  {
    key: "documento_disponible",
    name: "zensya_documento_disponible",
    label: "Documento disponible",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tienes un documento disponible",
    body: "Hola {{1}}, {{2}} dejó disponible un documento para ti. Puedes verlo en tu portal: {{3}} con tu clave.",
    variables: ["Nombre del paciente", "Sede", "Enlace al portal"],
    example: ["Camila", "Clínica Centro", "https://zensya.cl/portal/centro"],
  },
  {
    key: "firma_consentimiento",
    name: "zensya_firma_consentimiento",
    label: "Consentimiento por firmar",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tienes un consentimiento por firmar",
    body: "Hola {{1}}, {{2}} te pide firmar «{{3}}» antes de tu atención. Puedes hacerlo desde tu celular en {{4}} en menos de dos minutos.",
    variables: ["Nombre del paciente", "Sede", "Consentimiento", "Enlace para firmar"],
    example: ["Camila", "Clínica Centro", "Consentimiento de procedimiento estético", "https://zensya.cl/firmar/abc"],
  },
  {
    key: "presupuesto_enviado",
    name: "zensya_presupuesto_enviado",
    label: "Presupuesto enviado",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tu presupuesto está listo",
    body: "Hola {{1}}, {{2}} te envió el presupuesto «{{3}}». Puedes revisarlo y aceptarlo en {{4}} hasta el {{5}}. Si tienes dudas, responde este mensaje.",
    variables: ["Nombre del paciente", "Sede", "Presupuesto", "Enlace", "Vigencia"],
    example: ["Camila", "Clínica Centro", "Presupuesto N.º 12", "https://zensya.cl/presupuesto/abc", "15 de diciembre"],
  },
  {
    key: "enlace_pago",
    name: "zensya_enlace_pago",
    label: "Enlace de pago",
    transactional: true,
    category: "UTILITY",
    language: "es",
    subject: "Tienes un pago pendiente",
    body: "Hola {{1}}, {{2}} te envía el cobro de «{{3}}» por {{4}}. Puedes pagarlo en línea en {{5}} cuando te acomode.",
    variables: ["Nombre del paciente", "Sede", "Concepto", "Monto", "Enlace de pago"],
    example: ["Camila", "Clínica Centro", "Abono de la cita del 7 de diciembre", "$15.000", "https://zensya.cl/pagar/abc"],
  },
  {
    key: "encuesta",
    name: "zensya_encuesta_atencion",
    label: "Encuesta de satisfacción",
    transactional: false,
    category: "UTILITY",
    language: "es",
    subject: "¿Cómo fue tu atención?",
    body: "Hola {{1}}, gracias por atenderte en {{2}}. ¿Nos cuentas cómo te fue? Responde en {{3}} en menos de un minuto.",
    variables: ["Nombre del paciente", "Sede", "Enlace a la encuesta"],
    example: ["Camila", "Clínica Centro", "https://zensya.cl/e/abc"],
  },
];

/**
 * Los que la app envía hoy. Los otros tres (confirmación, documento y enlace de pago) no los manda nadie:
 * no se muestran en Configuración ni se piden aprobar.
 */
export const TEMPLATES_IN_USE: TemplateKey[] = ["recordatorio_cita", "encuesta", "oferta_lista_espera", "cita_cancelada", "firma_consentimiento", "presupuesto_enviado"];

export const catalogByKey = (key: string) => TEMPLATE_CATALOG.find((t) => t.key === key) ?? null;
export const catalogByName = (name: string) => TEMPLATE_CATALOG.find((t) => t.name === name) ?? null;

/**
 * Revisa lo que Meta exige antes de enviar a aprobación: nombre válido, variables {{1}}…{{n}} seguidas,
 * ninguna al principio ni al final, ejemplo para cada una, a lo más 3 botones de respuesta rápida de hasta 25 letras.
 * Devuelve la lista de problemas (vacía si está lista).
 */
export function templateProblems(t: CatalogTemplate): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9_]{1,512}$/.test(t.name)) problems.push("nombre inválido");
  const nums = Array.from(t.body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1]));
  const distinct = Array.from(new Set(nums)).sort((a, b) => a - b);
  if (distinct.some((n, i) => n !== i + 1)) problems.push("variables no correlativas");
  if (distinct.length !== t.variables.length || t.example.length !== t.variables.length) problems.push("faltan ejemplos o nombres de variables");
  if (/^\s*\{\{/.test(t.body) || /\}\}\s*[.!?]?\s*$/.test(t.body)) problems.push("variable al principio o al final");
  if (t.body.length > 1024) problems.push("cuerpo de más de 1.024 caracteres");
  if ((t.buttons?.length ?? 0) > 3) problems.push("más de 3 botones");
  if (t.buttons?.some((b) => b.text.length > 25)) problems.push("botón de más de 25 caracteres");
  if (!TEMPLATE_CATEGORIES.includes(t.category)) problems.push("categoría desconocida");
  return problems;
}

/** Componentes para crear la plantilla en Meta (cuerpo con ejemplo y, si tiene, botones de respuesta rápida). */
export function metaTemplateComponents(t: CatalogTemplate) {
  const components: Array<Record<string, unknown>> = [{ type: "BODY", text: t.body, example: { body_text: [t.example] } }];
  if (t.buttons?.length) components.push({ type: "BUTTONS", buttons: t.buttons.map((b) => ({ type: "QUICK_REPLY", text: b.text })) });
  return components;
}

/** Reemplaza {{n}} por los valores (texto plano; quien arma HTML escapa). */
export function fillTemplate(body: string, values: string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_m, n) => values[Number(n) - 1] ?? "");
}

/** Lo que Meta acepta como parámetro: sin saltos de línea, tabs ni 4 espacios seguidos, hasta 200 caracteres. */
export function cleanParam(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {4,}/g, "   ")
    .trim()
    .slice(0, 200);
}

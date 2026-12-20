/**
 * PS03 · Catálogo de planes, sin base de datos. Sale de la página de precios publicada (zensya.cl, 2026-12-01):
 * límites, la matriz de 65 funcionalidades y los módulos de IA que se venden aparte. Cambiar un precio o un límite
 * es cambiar este archivo (con su prueba), no una tabla.
 */

export type PlanKey = "basic" | "pro" | "enterprise";
export const PLAN_KEYS: PlanKey[] = ["basic", "pro", "enterprise"];

/** `null` = ilimitado. */
export type PlanLimits = {
  professionalsIncluded: number | null;
  professionalsMax: number | null;
  supportUsers: number | null;
  sites: number | null;
  boxes: number | null;
  receiptsPerMonth: number | null;
  storageBytes: number;
};

const GB = 1024 ** 3;

export const PLANS: Record<
  PlanKey,
  { key: PlanKey; name: string; priceUsd: number; annualPriceUsd: number; extraProfessionalUsd: number; extraSiteUsd: number | null; limits: PlanLimits }
> = {
  basic: {
    key: "basic",
    name: "Basic",
    priceUsd: 59,
    annualPriceUsd: 47,
    extraProfessionalUsd: 12,
    extraSiteUsd: null,
    limits: { professionalsIncluded: 7, professionalsMax: 20, supportUsers: 3, sites: 1, boxes: 5, receiptsPerMonth: 150, storageBytes: 10 * GB },
  },
  pro: {
    key: "pro",
    name: "Pro",
    priceUsd: 149,
    annualPriceUsd: 119,
    extraProfessionalUsd: 8,
    extraSiteUsd: 49,
    limits: { professionalsIncluded: 15, professionalsMax: null, supportUsers: null, sites: 2, boxes: null, receiptsPerMonth: null, storageBytes: 100 * GB },
  },
  enterprise: {
    key: "enterprise",
    name: "Enterprise",
    priceUsd: 259,
    annualPriceUsd: 207,
    extraProfessionalUsd: 6,
    extraSiteUsd: null,
    limits: {
      professionalsIncluded: 30,
      professionalsMax: null,
      supportUsers: null,
      sites: null,
      boxes: null,
      receiptsPerMonth: null,
      storageBytes: 1024 * GB,
    },
  },
};

/** `true` incluida, `false` no incluida, texto = incluida con ese alcance. */
type Availability = boolean | string;
export type FeatureRow = {
  key: string;
  label: string;
  module: string;
  basic: Availability;
  pro: Availability;
  enterprise: Availability;
  /**
   * Pantallas («/agenda») o endpoints («/api/appointments») que la implementan.
   * Obligatorio sin «soon»: `tests/catalogHonesty.test.ts` verifica que exista su page.tsx o route.ts.
   */
  at?: string[];
  /** Sin función todavía: se muestra «Próximamente» (auditoría 8-12, P1 #6). Al construirla se quita y se declara `at`. */
  soon?: true;
};

const GP = "Gestión de Pacientes";
const GC = "Gestión Clínica";
const OP = "Control de Operaciones";
const FR = "Fidelización y Retención";
const CRM = "CRM";
const CO = "Conectividad";
const IA = "Novedades IA";
const PRO_TEL = "Sin marca, con botón para Instagram y WhatsApp";

/** Matriz de funcionalidades por plan, tal como se publica. */
export const FEATURES: FeatureRow[] = [
  { key: "agenda", at: ["/agenda", "/api/appointments"], label: "Agenda médica", module: GP, basic: true, pro: true, enterprise: true },
  { key: "online_booking", at: ["/reservar/[key]", "/api/public/booking/[key]/book"], label: "Agendamiento online", module: GP, basic: "1 link con la marca Zensya", pro: PRO_TEL, enterprise: PRO_TEL },
  { key: "confirmations", at: ["/cita/[token]", "/api/cron/appointment-reminders"], label: "Confirmaciones de citas", module: GP, basic: "Por correo", pro: "Correo y WhatsApp", enterprise: "Correo y WhatsApp" },
  {
    key: "self_service", at: ["/enlace/[token]", "/api/enlace/[token]"],
    label: "Autogestión de citas",
    module: GP,
    basic: "Confirmar y cancelar",
    pro: "Confirmar, cancelar y reagendar",
    enterprise: "Confirmar, cancelar y reagendar",
  },
  { key: "waiting_room", at: ["/api/appointments/[id]/arrival", "/api/recepcion/panel"], label: "Llegada y sala de espera", module: GP, basic: true, pro: true, enterprise: true },
  { key: "guided_visit", at: ["/atenciones/[appointmentId]", "/api/consultations/[appointmentId]/start"], label: "Consulta guiada", module: GP, basic: true, pro: true, enterprise: true },
  { key: "clinical_record", at: ["/pacientes/[id]", "/api/patients/[id]/clinical-history"], label: "Ficha clínica", module: GP, basic: true, pro: true, enterprise: true },
  { key: "patient_images", at: ["/api/patients/[id]/imaging", "/api/imaging/upload"], label: "Imágenes del paciente", module: GP, basic: "10 GB", pro: "100 GB", enterprise: "1 TB" },
  { key: "prescriptions", at: ["/plantillas", "/api/patients/[id]/documents"], label: "Recetas", module: GP, basic: "Receta en PDF", pro: "Receta en PDF", enterprise: "Receta en PDF" },
  { key: "documents", at: ["/plantillas", "/api/patients/[id]/documents"], label: "Documentos personalizables", module: GP, basic: "3 plantillas", pro: "Ilimitados", enterprise: "Ilimitados" },
  {
    key: "consents", at: ["/firmar/[token]", "/api/consent-requests"],
    label: "Consentimientos informados",
    module: GP,
    basic: "En el box · 3 modelos",
    pro: "También desde el celular",
    enterprise: "También desde el celular",
  },
  { key: "resources", at: ["/configuracion/recursos", "/api/resources"], label: "Gestión de recursos", module: GP, basic: "Hasta 5 boxes", pro: "Boxes ilimitados", enterprise: "Boxes ilimitados" },
  { key: "esignature", label: "Firma electrónica", module: GP, basic: false, pro: true, enterprise: true, soon: true },
  { key: "telemedicine", label: "Telemedicina", module: GP, basic: false, pro: true, enterprise: true, soon: true },
  { key: "waitlist", at: ["/lista-espera/[token]", "/api/waitlist"], label: "Lista de espera", module: GP, basic: false, pro: true, enterprise: true },
  { key: "group_sessions", at: ["/agenda", "/api/group-sessions"], label: "Citas grupales y por turnos", module: GP, basic: false, pro: true, enterprise: true },
  { key: "aesthetic_face", at: ["/atenciones/[appointmentId]"], label: "Ficha estética facial", module: GP, basic: false, pro: true, enterprise: true },
  { key: "dicom", at: ["/pacientes/[id]", "/api/imaging/dicom/studies"], label: "Visor de imágenes DICOM", module: GP, basic: false, pro: true, enterprise: true },
  { key: "patient_portal", at: ["/portal/[slug]", "/api/portal/[slug]/perfil"], label: "Portal del paciente", module: GP, basic: false, pro: false, enterprise: true },
  {
    key: "treatments", at: ["/configuracion/tratamientos", "/api/treatment-plans", "/presupuesto/[token]"],
    label: "Tratamientos y presupuestos",
    module: GC,
    basic: "Catálogo con precios",
    pro: "Planes por etapas y presupuesto en PDF",
    enterprise: "Planes por etapas y presupuesto en PDF",
  },
  {
    key: "payments_expenses", at: ["/caja/gastos", "/api/expenses"],
    label: "Pagos y gastos",
    module: GC,
    basic: "Ingresos y egresos",
    pro: "Centros de costo y cuentas por pagar",
    enterprise: "Centros de costo y cuentas por pagar",
  },
  {
    key: "payroll", at: ["/liquidaciones", "/api/payroll"],
    label: "Remuneraciones",
    module: GC,
    basic: "1 porcentaje fijo por profesional",
    pro: "Completas: descuentos, bonos y exportación",
    enterprise: "Completas: descuentos, bonos y exportación",
  },
  {
    key: "fee_receipts", at: ["/mis-boletas", "/api/professional-payouts/invoices"],
    label: "Boletas de honorarios",
    module: GC,
    basic: "Registro de boletas",
    pro: "Liquidación automática con retención",
    enterprise: "Liquidación automática con retención",
  },
  {
    key: "labs", at: ["/api/exam-orders/catalog", "/api/patients/[id]/exam-orders"],
    label: "Laboratorios y exámenes",
    module: GC,
    basic: "Orden de exámenes en PDF",
    pro: "Resultados dentro de la ficha",
    enterprise: "Resultados dentro de la ficha",
  },
  {
    key: "inventory", at: ["/inventario", "/api/inventario"],
    label: "Inventario",
    module: GC,
    basic: "1 bodega · 50 productos",
    pro: "3 bodegas · 500 productos",
    enterprise: "Ilimitado, con lotes y vencimientos",
  },
  { key: "agreements", at: ["/configuracion/convenios", "/api/agreements"], label: "Convenios", module: GC, basic: false, pro: true, enterprise: true },
  { key: "equipment", at: ["/configuracion/recursos", "/api/resources/[id]/mantenciones"], label: "Equipos médicos y mantenciones", module: GC, basic: false, pro: true, enterprise: true },
  { key: "adverse_events", at: ["/eventos-adversos", "/api/eventos-adversos"], label: "Registro de eventos adversos", module: GC, basic: false, pro: false, enterprise: true },
  { key: "rem_report", label: "Reporte REM del Minsal", module: GC, basic: false, pro: false, enterprise: true, soon: true },
  {
    key: "cash", at: ["/caja", "/api/caja/turno"],
    label: "Recaudación y cajas",
    module: OP,
    basic: "Caja diaria con cierre",
    pro: "Caja por usuario y turno, con arqueo guiado",
    enterprise: "Caja por usuario y turno, con arqueo guiado",
  },
  { key: "receipts", label: "Emisión de boletas", module: OP, basic: "Hasta 150 al mes", pro: "Sin tope", enterprise: "Sin tope", soon: true },
  {
    key: "cash_flow", at: ["/caja/flujo", "/api/cashflow"],
    label: "Flujo de caja automático",
    module: OP,
    basic: "Saldo del día y del mes",
    pro: "Proyección a 30 días y gráficos",
    enterprise: "Proyección, comparación entre periodos y exportación",
  },
  { key: "internal_chat", at: ["/chat", "/api/chat/messages"], label: "Chat interno", module: OP, basic: true, pro: true, enterprise: true },
  { key: "internal_alerts", at: ["/notificaciones", "/api/internal-alerts"], label: "Alertas internas", module: OP, basic: true, pro: true, enterprise: true },
  { key: "vacations", at: ["/vacaciones", "/api/vacations/team"], label: "Vacaciones del equipo", module: OP, basic: true, pro: true, enterprise: true },
  { key: "reports", at: ["/reportes", "/api/reportes"], label: "Reportes", module: OP, basic: "3 meses de historial", pro: "12 meses de historial", enterprise: "Historial completo" },
  {
    key: "appointment_tasks", at: ["/tareas/automatizaciones", "/api/cron/appointment-automations"],
    label: "Tareas automáticas de citas",
    module: OP,
    basic: "2 listas: recordatorio y confirmación",
    pro: "10 propias",
    enterprise: "Ilimitadas",
  },
  { key: "email_templates", at: ["/api/clinic-settings/email-templates"], label: "Plantillas de correo", module: OP, basic: "Con tu logo", pro: "Editables", enterprise: "Editables" },
  { key: "invoicing_integrations", label: "Integración con facturadores", module: OP, basic: false, pro: true, enterprise: true, soon: true },
  { key: "branches", at: ["/sucursales", "/api/sucursales"], label: "Gestión de sucursales", module: OP, basic: "1 sede", pro: "2 sedes · +$49 c/u extra", enterprise: "Ilimitadas" },
  { key: "performance_panel", at: ["/inicio", "/api/dashboard/widgets"], label: "Panel de desempeño", module: FR, basic: false, pro: false, enterprise: true },
  { key: "custom_dashboards", at: ["/inicio", "/api/dashboard/layout"], label: "Paneles a medida", module: OP, basic: false, pro: false, enterprise: true },
  { key: "app_connections", label: "Conexión con otras apps", module: OP, basic: false, pro: false, enterprise: true, soon: true },
  {
    key: "booking_campaigns", at: ["/crm/campanas", "/api/campaigns"],
    label: "Campañas de agendamiento",
    module: FR,
    basic: "Origen de cada paciente",
    pro: "Medición por campaña",
    enterprise: "Medición por campaña",
  },
  {
    key: "email_marketing", at: ["/crm/campanas/correo/[id]", "/api/crm/email"],
    label: "Email marketing y promociones",
    module: FR,
    basic: "200 correos al mes",
    pro: "1.000 correos al mes",
    enterprise: "10.000 correos al mes",
  },
  {
    key: "surveys", at: ["/encuesta/[token]", "/api/cron/satisfaction-surveys"],
    label: "Encuestas de satisfacción",
    module: FR,
    basic: "Encuesta NPS",
    pro: "Resultados por profesional",
    enterprise: "Resultados por profesional",
  },
  { key: "social_networks", label: "Redes sociales de la clínica", module: FR, basic: false, pro: true, enterprise: true, soon: true },
  { key: "landing_pages", at: ["/crm/captacion", "/f/[slug]", "/l/[slug]"], label: "Landing pages y formularios", module: FR, basic: false, pro: true, enterprise: true },
  { key: "lead_to_patient", at: ["/api/leads/[id]/convert"], label: "Lead a paciente en un clic", module: CRM, basic: true, pro: true, enterprise: true },
  {
    key: "omnichannel_inbox", at: ["/crm/conversaciones", "/api/chat-meta/conversations"],
    label: "Bandeja omnicanal",
    module: CRM,
    basic: "Messenger",
    pro: "WhatsApp, Instagram, Facebook, correo y chat web",
    enterprise: "WhatsApp, Instagram, Facebook, correo y chat web",
  },
  { key: "web_chat", at: ["/chat-sitio/[key]", "/api/public/webchat/[key]/start"], label: "Chat en la web de la clínica", module: CRM, basic: "Con la marca Zensya", pro: "Sin marca", enterprise: "Sin marca" },
  { key: "pipeline", at: ["/crm/seguimiento", "/api/leads/pipeline"], label: "Pipeline de pacientes", module: CRM, basic: "Hasta 100 contactos", pro: "Completo", enterprise: "Completo" },
  { key: "interaction_history", at: ["/crm/contactos", "/api/crm/contacts"], label: "Historial de interacciones", module: CRM, basic: "Últimos 90 días", pro: "Completo", enterprise: "Completo" },
  { key: "crm_tasks", at: ["/tareas", "/api/tareas"], label: "Tareas y recordatorios", module: CRM, basic: "Hasta 50 tareas", pro: "Ilimitadas", enterprise: "Ilimitadas" },
  {
    key: "treatment_followup", at: ["/seguimiento", "/api/seguimiento"],
    label: "Seguimiento de tratamientos",
    module: CRM,
    basic: "Alerta de controles vencidos",
    pro: "Seguimiento automático",
    enterprise: "Seguimiento automático",
  },
  {
    key: "segmentation", at: ["/crm/contactos", "/api/crm/lists"],
    label: "Segmentación",
    module: CRM,
    basic: "Filtros simples",
    pro: "Filtros simples",
    enterprise: "Segmentos que se actualizan solos",
  },
  {
    key: "online_payments",
    label: "Pagos en línea",
    module: CO,
    basic: "1 medio de pago",
    pro: "Todos los medios de pago",
    enterprise: "Todos los medios de pago",
    soon: true,
  },
  { key: "google_calendar", label: "Google Calendar", module: CO, basic: "De Zensya a Google", pro: "En ambos sentidos", enterprise: "En ambos sentidos", soon: true },
  { key: "imed", label: "Licencias y bonos con IMED", module: CO, basic: false, pro: true, enterprise: true, soon: true },
  { key: "recemed", label: "Recetas con Recemed", module: CO, basic: false, pro: true, enterprise: true, soon: true },
  { key: "fhir", at: ["/api/fhir/r4/metadata"], label: "Interoperabilidad HL7 FHIR", module: CO, basic: false, pro: false, enterprise: true },
  { key: "api_webhooks", at: ["/configuracion/api", "/api/configuracion/webhooks", "/api/v1/patients"], label: "API y webhooks", module: CO, basic: false, pro: false, enterprise: true },
  { key: "ai_booking_assistant", at: ["/api/public/booking/[key]/assistant"], label: "Asistente de reserva IA", module: IA, basic: "30 conversaciones al mes", pro: true, enterprise: true },
  { key: "ai_suggested_replies", at: ["/api/ai/suggest-reply"], label: "Respuestas sugeridas IA", module: IA, basic: "50 al mes", pro: true, enterprise: true },
  { key: "ai_lead_score", at: ["/api/ai/score-lead"], label: "Puntaje de leads IA", module: IA, basic: false, pro: true, enterprise: true },
];

export type FeatureKey = (typeof FEATURES)[number]["key"];
export const featureRow = (key: string) => FEATURES.find((f) => f.key === key) ?? null;

/** El plan más bajo que incluye una funcionalidad (para la tarjeta «Disponible en Pro»). */
export function lowestPlanWith(key: string): PlanKey | null {
  const row = featureRow(key);
  if (!row) return null;
  return PLAN_KEYS.find((p) => row[p] !== false) ?? null;
}

export type AiModuleKey = "notes" | "summary" | "crm_agent" | "contact_center" | "reports" | "controller";
export const AI_MODULES: Record<
  AiModuleKey,
  {
    key: AiModuleKey;
    label: string;
    priceUsd: number;
    unit: "profesional" | "centro" | "sede";
    plans: PlanKey[];
    basicTrial: string | null;
    /** Pantallas o endpoints que lo implementan (obligatorio sin «soon»). */
    at?: string[];
    /** Sin función todavía: se muestra «Próximamente» y no se puede activar (auditoría 8-12, PS13/IA02). */
    soon?: true;
  }
> = {
  notes: {
    key: "notes",
    label: "Notas clínicas IA",
    priceUsd: 15,
    unit: "profesional",
    plans: ["basic", "pro", "enterprise"],
    basicTrial: "10 dictados al mes",
    at: ["/dictado", "/api/ai/voice-draft"],
  },
  summary: {
    key: "summary",
    label: "Resumen clínico IA",
    priceUsd: 9,
    unit: "profesional",
    plans: ["basic", "pro", "enterprise"],
    basicTrial: "5 resúmenes al mes",
    soon: true,
  },
  // Pausado: la IA se retomará más adelante (19-12-2026). No se vende ni se puede activar.
  crm_agent: { key: "crm_agent", label: "Agente IA del CRM", priceUsd: 49, unit: "centro", plans: ["pro", "enterprise"], basicTrial: null, soon: true },
  contact_center: { key: "contact_center", label: "Contact Center IA", priceUsd: 99, unit: "sede", plans: ["pro", "enterprise"], basicTrial: null, soon: true },
  reports: { key: "reports", label: "Reportes IA", priceUsd: 15, unit: "centro", plans: ["pro", "enterprise"], basicTrial: null, soon: true },
  controller: { key: "controller", label: "Contralor IA", priceUsd: 29, unit: "centro", plans: ["enterprise"], basicTrial: null, soon: true },
};
export const AI_MODULE_KEYS = Object.keys(AI_MODULES) as AiModuleKey[];

/** Plan a partir del nombre libre que guardaba el super-admin («Pro», «Plan Enterprise»…). */
export function planKeyFromName(name: string | null | undefined): PlanKey | null {
  const n = (name ?? "").toLowerCase();
  for (const key of ["enterprise", "pro", "basic"] as PlanKey[]) if (new RegExp(`\\b${key}\\b`).test(n)) return key;
  return null;
}

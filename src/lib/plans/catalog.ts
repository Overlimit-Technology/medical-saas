/**
 * PS03 · Catálogo de planes, sin base de datos. Sale de la página de precios publicada (zensya.cl, 2026-12-01):
 * límites, la matriz de 65 funcionalidades y los módulos de IA que se venden aparte. Cambiar un precio o un límite
 * es cambiar este archivo (con su prueba), no una tabla.
 */

export type PlanKey = "esencial" | "consulta" | "plus" | "total";
export const PLAN_KEYS: PlanKey[] = ["esencial", "consulta", "plus", "total"];

/** Llaves anteriores a los planes 2027. Se siguen leyendo: basic → consulta, pro → plus, enterprise → total. */
export type LegacyPlanKey = "basic" | "pro" | "enterprise";
export const LEGACY_PLAN_KEYS: Record<LegacyPlanKey, PlanKey> = { basic: "consulta", pro: "plus", enterprise: "total" };

/** Llave guardada (nueva o antigua) → llave 2027. `null` si no se reconoce. */
export function normalizePlanKey(raw: string | null | undefined): PlanKey | null {
  const key = (raw ?? "").trim().toLowerCase();
  if ((PLAN_KEYS as string[]).includes(key)) return key as PlanKey;
  if (key in LEGACY_PLAN_KEYS) return LEGACY_PLAN_KEYS[key as LegacyPlanKey];
  return null;
}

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

/** Precios netos en CLP, al mes. Todos se cobran «+ IVA». */
export const IVA_RATE = 0.19;
/** Mensaje de WhatsApp por sobre el cupo del plan (fase 2.4). */
export const WHATSAPP_EXTRA_MESSAGE_CLP = 35;
/** Instagram o Messenger en los planes donde no vienen incluidos, por canal. */
export const PAID_CHANNEL_CLP = 5_000;
/** Esencial no admite más profesionales que esto: hay que pasarse a Consulta. */
export const ESENCIAL_MAX_PROFESSIONALS = 5;

export type PlanDef = {
  key: PlanKey;
  name: string;
  /** Precio mensual neto en CLP (+ IVA). */
  priceClp: number;
  /** `false` mientras el precio esté «por confirmar». */
  priceConfirmed: boolean;
  /** Profesional adicional por sobre los incluidos (solo Esencial); `null` = no se venden sueltos. */
  extraProfessionalClp: number | null;
  /** Mensajes de WhatsApp incluidos al mes. WhatsApp viene en todos los planes. */
  whatsappIncluded: number;
  /** Instagram y Messenger: precio por canal al mes, o `null` si vienen incluidos. */
  paidChannelClp: number | null;
  limits: PlanLimits;
};

export const PLANS: Record<PlanKey, PlanDef> = {
  esencial: {
    key: "esencial",
    name: "Esencial",
    priceClp: 10_000,
    priceConfirmed: true,
    // Por confirmar: $5.000 por profesional extra, hasta 5 en total.
    extraProfessionalClp: 5_000,
    whatsappIncluded: 100,
    paidChannelClp: PAID_CHANNEL_CLP,
    limits: {
      professionalsIncluded: 1,
      professionalsMax: ESENCIAL_MAX_PROFESSIONALS,
      supportUsers: 1,
      sites: 1,
      boxes: 2,
      receiptsPerMonth: 150,
      storageBytes: 5 * GB,
    },
  },
  consulta: {
    key: "consulta",
    name: "Consulta",
    priceClp: 59_000,
    priceConfirmed: false,
    extraProfessionalClp: null,
    whatsappIncluded: 300,
    paidChannelClp: PAID_CHANNEL_CLP,
    limits: { professionalsIncluded: 7, professionalsMax: 20, supportUsers: 3, sites: 1, boxes: 5, receiptsPerMonth: 150, storageBytes: 10 * GB },
  },
  plus: {
    key: "plus",
    name: "Plus",
    priceClp: 119_000,
    priceConfirmed: true,
    extraProfessionalClp: null,
    whatsappIncluded: 1_000,
    paidChannelClp: null,
    limits: { professionalsIncluded: 15, professionalsMax: null, supportUsers: null, sites: 2, boxes: null, receiptsPerMonth: null, storageBytes: 100 * GB },
  },
  total: {
    key: "total",
    name: "Total",
    priceClp: 219_000,
    priceConfirmed: true,
    extraProfessionalClp: null,
    whatsappIncluded: 2_000,
    paidChannelClp: null,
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
  /** Si falta en la tabla, Esencial tiene lo mismo que Consulta (cambian el equipo y los cupos). */
  esencial: Availability;
  consulta: Availability;
  plus: Availability;
  total: Availability;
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
const FEATURE_TABLE: Array<Omit<FeatureRow, "esencial"> & { esencial?: Availability }> = [
  { key: "agenda", at: ["/agenda", "/api/appointments"], label: "Agenda médica", module: GP, consulta: true, plus: true, total: true },
  { key: "online_booking", at: ["/reservar/[key]", "/api/public/booking/[key]/book"], label: "Agendamiento online", module: GP, consulta: "1 link con la marca Zensya", plus: PRO_TEL, total: PRO_TEL },
  { key: "confirmations", at: ["/cita/[token]", "/api/cron/appointment-reminders"], label: "Confirmaciones de citas", module: GP, consulta: "Por correo", plus: "Correo y WhatsApp", total: "Correo y WhatsApp" },
  {
    key: "self_service", at: ["/enlace/[token]", "/api/enlace/[token]"],
    label: "Autogestión de citas",
    module: GP,
    consulta: "Confirmar y cancelar",
    plus: "Confirmar, cancelar y reagendar",
    total: "Confirmar, cancelar y reagendar",
  },
  { key: "waiting_room", at: ["/api/appointments/[id]/arrival", "/api/recepcion/panel"], label: "Llegada y sala de espera", module: GP, consulta: true, plus: true, total: true },
  { key: "guided_visit", at: ["/atenciones/[appointmentId]", "/api/consultations/[appointmentId]/start"], label: "Consulta guiada", module: GP, consulta: true, plus: true, total: true },
  { key: "clinical_record", at: ["/pacientes/[id]", "/api/patients/[id]/clinical-history"], label: "Ficha clínica", module: GP, consulta: true, plus: true, total: true },
  { key: "patient_images", at: ["/api/patients/[id]/imaging", "/api/imaging/upload"], label: "Imágenes del paciente", module: GP, consulta: "10 GB", plus: "100 GB", total: "1 TB" },
  { key: "prescriptions", at: ["/api/patients/[id]/prescriptions", "/api/prescriptions/search"], label: "Recetas", module: GP, consulta: "Receta en PDF", plus: "Con vademécum", total: "Con vademécum" },
  { key: "documents", at: ["/plantillas", "/api/patients/[id]/documents"], label: "Documentos personalizables", module: GP, consulta: "3 plantillas", plus: "Ilimitados", total: "Ilimitados" },
  {
    key: "consents", at: ["/firmar/[token]", "/api/consent-requests"],
    label: "Consentimientos informados",
    module: GP,
    consulta: "En el box · 3 modelos",
    plus: "También desde el celular",
    total: "También desde el celular",
  },
  { key: "resources", at: ["/configuracion/recursos", "/api/resources"], label: "Gestión de recursos", module: GP, consulta: "Hasta 5 boxes", plus: "Boxes ilimitados", total: "Boxes ilimitados" },
  { key: "esignature", label: "Firma electrónica", module: GP, consulta: false, plus: true, total: true, soon: true },
  { key: "telemedicine", at: ["/agenda", "/api/profile/videollamada"], label: "Telemedicina", module: GP, consulta: false, plus: "Con tu Meet, Zoom o Teams", total: "Con tu Meet, Zoom o Teams" },
  { key: "waitlist", at: ["/lista-espera/[token]", "/api/waitlist"], label: "Lista de espera", module: GP, consulta: false, plus: true, total: true },
  { key: "group_sessions", at: ["/agenda", "/api/group-sessions"], label: "Citas grupales y por turnos", module: GP, consulta: false, plus: true, total: true },
  { key: "aesthetic_face", at: ["/atenciones/[appointmentId]"], label: "Ficha estética facial", module: GP, consulta: false, plus: true, total: true },
  { key: "dicom", at: ["/pacientes/[id]", "/api/imaging/dicom/studies"], label: "Visor de imágenes DICOM", module: GP, consulta: false, plus: true, total: true },
  { key: "patient_portal", at: ["/portal/[slug]", "/api/portal/[slug]/perfil"], label: "Portal del paciente", module: GP, consulta: false, plus: false, total: true },
  {
    key: "treatments", at: ["/configuracion/tratamientos", "/api/treatment-plans", "/presupuesto/[token]"],
    label: "Tratamientos y presupuestos",
    module: GC,
    consulta: "Catálogo con precios",
    plus: "Planes por etapas y presupuesto en PDF",
    total: "Planes por etapas y presupuesto en PDF",
  },
  {
    key: "payments_expenses", at: ["/caja/gastos", "/api/expenses"],
    label: "Pagos y gastos",
    module: GC,
    consulta: "Ingresos y egresos",
    plus: "Gastos por área y cuentas por pagar",
    total: "Gastos por área y cuentas por pagar",
  },
  {
    key: "payroll", at: ["/liquidaciones", "/api/payroll"],
    label: "Remuneraciones",
    module: GC,
    consulta: "1 porcentaje fijo por profesional",
    plus: "Completas: descuentos, bonos y exportación",
    total: "Completas: descuentos, bonos y exportación",
  },
  {
    key: "fee_receipts", at: ["/mis-boletas", "/api/professional-payouts/invoices"],
    label: "Boletas de honorarios",
    module: GC,
    consulta: "Registro de boletas",
    plus: "Liquidación automática con retención",
    total: "Liquidación automática con retención",
  },
  {
    key: "labs", at: ["/api/exam-orders/catalog", "/api/patients/[id]/exam-orders"],
    label: "Laboratorios y exámenes",
    module: GC,
    consulta: "Orden de exámenes en PDF",
    plus: "Resultados dentro de la ficha",
    total: "Resultados dentro de la ficha",
  },
  {
    key: "inventory", at: ["/inventario", "/api/inventario"],
    label: "Inventario",
    module: GC,
    consulta: "1 bodega · 50 productos",
    plus: "3 bodegas · 500 productos",
    total: "Ilimitado, con lotes y vencimientos",
  },
  { key: "agreements", at: ["/configuracion/convenios", "/api/agreements"], label: "Convenios", module: GC, consulta: false, plus: true, total: true },
  { key: "equipment", at: ["/configuracion/recursos", "/api/resources/[id]/mantenciones"], label: "Equipos médicos y mantenciones", module: GC, consulta: false, plus: true, total: true },
  { key: "adverse_events", at: ["/eventos-adversos", "/api/eventos-adversos"], label: "Registro de incidentes", module: GC, consulta: false, plus: false, total: true },
  { key: "rem_report", label: "Reporte REM del Minsal", module: GC, consulta: false, plus: false, total: true, soon: true },
  {
    key: "cash", at: ["/caja", "/api/caja/turno"],
    label: "Recaudación y cajas",
    module: OP,
    consulta: "Caja diaria con cierre",
    plus: "Caja por usuario y turno, con arqueo guiado",
    total: "Caja por usuario y turno, con arqueo guiado",
  },
  { key: "receipts", label: "Emisión de boletas", module: OP, consulta: "Hasta 150 al mes", plus: "Sin tope", total: "Sin tope", soon: true },
  {
    key: "cash_flow", at: ["/caja/flujo", "/api/cashflow"],
    label: "Flujo de caja automático",
    module: OP,
    consulta: "Saldo del día y del mes",
    plus: "Proyección a 30 días y gráficos",
    total: "Proyección, comparación entre periodos y exportación",
  },
  { key: "internal_chat", at: ["/chat", "/api/chat/messages"], label: "Chat interno", module: OP, consulta: true, plus: true, total: true },
  { key: "internal_alerts", at: ["/notificaciones", "/api/internal-alerts"], label: "Alertas internas", module: OP, consulta: true, plus: true, total: true },
  { key: "vacations", at: ["/vacaciones", "/api/vacations/team"], label: "Vacaciones del equipo", module: OP, consulta: true, plus: true, total: true },
  { key: "reports", at: ["/reportes", "/api/reportes"], label: "Reportes", module: OP, consulta: "3 meses de historial", plus: "12 meses de historial", total: "Historial completo" },
  {
    key: "appointment_tasks", at: ["/tareas/automatizaciones", "/api/cron/appointment-automations"],
    label: "Tareas automáticas de citas",
    module: OP,
    consulta: "2 listas: recordatorio y confirmación",
    plus: "10 propias",
    total: "Ilimitadas",
  },
  { key: "email_templates", at: ["/api/clinic-settings/email-templates"], label: "Plantillas de correo", module: OP, consulta: "Con tu logo", plus: "Editables", total: "Editables" },
  { key: "invoicing_integrations", label: "Integración con facturadores", module: OP, consulta: false, plus: true, total: true, soon: true },
  { key: "branches", at: ["/sucursales", "/api/sucursales"], label: "Gestión de sucursales", module: OP, consulta: "1 sede", plus: "2 sedes · +$49 c/u extra", total: "Ilimitadas" },
  { key: "performance_panel", at: ["/inicio", "/api/dashboard/widgets"], label: "Panel de desempeño", module: FR, consulta: false, plus: false, total: true },
  { key: "custom_dashboards", at: ["/inicio", "/api/dashboard/layout"], label: "Paneles a medida", module: OP, consulta: false, plus: false, total: true },
  { key: "app_connections", label: "Conexión con otras apps", module: OP, consulta: false, plus: false, total: true, soon: true },
  {
    key: "booking_campaigns", at: ["/crm/campanas", "/api/campaigns"],
    label: "Campañas de agendamiento",
    module: FR,
    consulta: "Origen de cada paciente",
    plus: "Medición por campaña",
    total: "Medición por campaña",
  },
  {
    key: "email_marketing", at: ["/crm/campanas/correo/[id]", "/api/crm/email"],
    label: "Email marketing y promociones",
    module: FR,
    consulta: "200 correos al mes",
    plus: "1.000 correos al mes",
    total: "10.000 correos al mes",
  },
  {
    key: "surveys", at: ["/encuesta/[token]", "/api/cron/satisfaction-surveys"],
    label: "Encuestas de satisfacción",
    module: FR,
    consulta: "Encuesta NPS",
    plus: "Resultados por profesional",
    total: "Resultados por profesional",
  },
  { key: "social_networks", at: ["/crm/campanas", "/api/crm/redes"], label: "Redes sociales de la clínica", module: FR, consulta: false, plus: "Calendario y recordatorios", total: "Calendario y recordatorios" },
  { key: "landing_pages", at: ["/crm/captacion", "/f/[slug]", "/l/[slug]"], label: "Landing pages y formularios", module: FR, consulta: false, plus: true, total: true },
  { key: "lead_to_patient", at: ["/api/leads/[id]/convert"], label: "Lead a paciente en un clic", module: CRM, consulta: true, plus: true, total: true },
  {
    key: "omnichannel_inbox", at: ["/crm/conversaciones", "/api/chat-meta/conversations"],
    label: "Bandeja omnicanal",
    module: CRM,
    consulta: "Messenger",
    plus: "WhatsApp, Instagram, Facebook, correo y chat web",
    total: "WhatsApp, Instagram, Facebook, correo y chat web",
  },
  { key: "web_chat", at: ["/chat-sitio/[key]", "/api/public/webchat/[key]/start"], label: "Chat en la web de la clínica", module: CRM, consulta: "Con la marca Zensya", plus: "Sin marca", total: "Sin marca" },
  { key: "pipeline", at: ["/crm/seguimiento", "/api/leads/pipeline"], label: "Pipeline de pacientes", module: CRM, consulta: "Hasta 100 contactos", plus: "Completo", total: "Completo" },
  { key: "interaction_history", at: ["/crm/contactos", "/api/crm/contacts"], label: "Historial de interacciones", module: CRM, consulta: "Últimos 90 días", plus: "Completo", total: "Completo" },
  { key: "crm_tasks", at: ["/tareas", "/api/tareas"], label: "Tareas y recordatorios", module: CRM, consulta: "Hasta 50 tareas", plus: "Ilimitadas", total: "Ilimitadas" },
  {
    key: "treatment_followup", at: ["/seguimiento", "/api/seguimiento"],
    label: "Seguimiento de tratamientos",
    module: CRM,
    consulta: "Alerta de controles vencidos",
    plus: "Seguimiento automático",
    total: "Seguimiento automático",
  },
  {
    key: "segmentation", at: ["/crm/contactos", "/api/crm/lists"],
    label: "Segmentación",
    module: CRM,
    consulta: "Filtros simples",
    plus: "Filtros simples",
    total: "Segmentos que se actualizan solos",
  },
  {
    key: "online_payments",
    label: "Pagos en línea",
    module: CO,
    consulta: "1 medio de pago",
    plus: "Todos los medios de pago",
    total: "Todos los medios de pago",
    soon: true,
  },
  { key: "google_calendar", label: "Google Calendar", module: CO, consulta: "De Zensya a Google", plus: "En ambos sentidos", total: "En ambos sentidos", soon: true },
  { key: "imed", label: "Licencias y bonos con IMED", module: CO, consulta: false, plus: true, total: true, soon: true },
  { key: "recemed", label: "Recetas con Recemed", module: CO, consulta: false, plus: true, total: true, soon: true },
  { key: "fhir", at: ["/api/fhir/r4/metadata"], label: "Interoperabilidad HL7 FHIR", module: CO, consulta: false, plus: false, total: true },
  { key: "api_webhooks", at: ["/configuracion/api", "/api/configuracion/webhooks", "/api/v1/patients"], label: "API y webhooks", module: CO, consulta: false, plus: false, total: true },
  { key: "ai_booking_assistant", at: ["/api/public/booking/[key]/assistant"], label: "Asistente de reserva IA", module: IA, consulta: "30 conversaciones al mes", plus: true, total: true },
  { key: "ai_suggested_replies", at: ["/api/ai/suggest-reply"], label: "Respuestas sugeridas IA", module: IA, consulta: "50 al mes", plus: true, total: true },
  { key: "ai_lead_score", at: ["/api/ai/score-lead"], label: "Puntaje de leads IA", module: IA, consulta: false, plus: true, total: true },
];
export const FEATURES: FeatureRow[] = FEATURE_TABLE.map((row) => ({ ...row, esencial: row.esencial ?? row.consulta }));

export type FeatureKey = (typeof FEATURES)[number]["key"];
export const featureRow = (key: string) => FEATURES.find((f) => f.key === key) ?? null;

/** El plan más bajo que incluye una funcionalidad (para la tarjeta «Disponible en Plus»). */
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
    unit: "profesional" | "centro" | "sede";
    plans: PlanKey[];
    /** Prueba gratis en los planes de entrada (Esencial y Consulta). */
    entryTrial: string | null;
    /** Pantallas o endpoints que lo implementan (obligatorio sin «soon»). */
    at?: string[];
    /** Sin función todavía: se muestra «Próximamente» y no se puede activar (auditoría 8-12, PS13/IA02). */
    soon?: true;
  }
> = {
  notes: {
    key: "notes",
    label: "Notas clínicas IA",
    unit: "profesional",
    plans: ["esencial", "consulta", "plus", "total"],
    entryTrial: "10 dictados al mes",
    at: ["/dictado", "/api/ai/voice-draft"],
  },
  summary: {
    key: "summary",
    label: "Resumen clínico IA",
    unit: "profesional",
    plans: ["esencial", "consulta", "plus", "total"],
    entryTrial: "5 resúmenes al mes",
    soon: true,
  },
  // Pausado: la IA se retomará más adelante (19-12-2026). No se vende ni se puede activar.
  crm_agent: { key: "crm_agent", label: "Agente IA del CRM", unit: "centro", plans: ["plus", "total"], entryTrial: null, soon: true },
  contact_center: { key: "contact_center", label: "Contact Center IA", unit: "sede", plans: ["plus", "total"], entryTrial: null, soon: true },
  reports: { key: "reports", label: "Reportes IA", unit: "centro", plans: ["plus", "total"], entryTrial: null, soon: true },
  controller: { key: "controller", label: "Contralor IA", unit: "centro", plans: ["total"], entryTrial: null, soon: true },
};
export const AI_MODULE_KEYS = Object.keys(AI_MODULES) as AiModuleKey[];

/** Plan a partir del nombre libre que guardaba el super-admin («Pro», «Plan Enterprise», «Plus»…). */
export function planKeyFromName(name: string | null | undefined): PlanKey | null {
  const n = (name ?? "").toLowerCase();
  for (const key of ["total", "plus", "consulta", "esencial", "enterprise", "pro", "basic"]) {
    if (new RegExp(`\\b${key}\\b`).test(n)) return normalizePlanKey(key);
  }
  return null;
}

/** «$59.000 + IVA», con «(por confirmar)» si el precio aún no está cerrado. */
export function planPriceLabel(plan: PlanDef): string {
  const amount = "$" + String(plan.priceClp).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${amount} + IVA${plan.priceConfirmed ? "" : " (por confirmar)"}`;
}

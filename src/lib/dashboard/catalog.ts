/**
 * Catalogo del panel personalizable del admin: las metricas que se pueden poner en un widget,
 * los graficos que admite cada una y el formato del diseño guardado. Lo usan el navegador (selector
 * de widgets) y el servidor (calculo y validacion), asi que aqui no hay consultas.
 *
 * Las metricas salen de los modulos que existen en el codigo. Las funciones del mapa de Miro que
 * todavia no tienen datos no se ofrecen.
 */
import { z } from "zod";
import { compacta, placeAll } from "@/lib/dashboard/pack";
import { PERIODS, type PeriodKey } from "@/lib/dashboard/period";

// ---------------------------------------------------------------------------
// Graficos
// ---------------------------------------------------------------------------

export const CHARTS = ["kpi", "spark", "ring", "line", "area", "bar", "hbar", "donut", "stack", "table", "list", "files", "shortcut"] as const;
export type ChartType = (typeof CHARTS)[number];

export const CHART_LABEL: Record<ChartType, string> = {
  kpi: "Cifra",
  spark: "Cifra con tendencia",
  ring: "Anillo",
  line: "Líneas",
  area: "Área",
  bar: "Columnas",
  hbar: "Barras",
  donut: "Dona",
  stack: "Barra apilada",
  table: "Tabla",
  list: "Lista",
  files: "Archivos",
  shortcut: "Acceso directo",
};

// ---------------------------------------------------------------------------
// Tamaño: libre, pero siempre en casillas enteras de la rejilla
// ---------------------------------------------------------------------------

/**
 * Rejilla de 12 columnas, como Parrilla (Moxen): casillas de 52 px de alto con huecos de 10 px, asi que tres
 * filas miden 176 px. Se usa entera desde 880 px de ancho util; mas angosto, los widgets fluyen a media fila o
 * a fila completa (narrowLayout en pack.ts). Las medidas en pantalla estan en parrilla.css.
 */
export const GRID = { cols: 12, maxRows: 24, minRows: 8, rowPx: 52, gapPx: 10, wideFrom: 880 } as const;

/** Ancho (1 a 12 columnas) y alto (1 a 24 filas) de un widget, en casillas. */
export type Span = { w: number; h: number };

/** Atajos con nombre. Cualquier otra combinacion que respete el minimo del grafico tambien vale. */
export const PRESETS = [
  { id: "s", label: "Pequeño", w: 3, h: 3 },
  { id: "m", label: "Mediano", w: 6, h: 3 },
  { id: "l", label: "Grande", w: 6, h: 6 },
  { id: "full", label: "Ancho completo", w: 12, h: 3 },
  { id: "xl", label: "Completo alto", w: 12, h: 6 },
] as const;

export const presetOf = (span: Span) => PRESETS.find((p) => p.w === span.w && p.h === span.h) ?? null;
export const spanLabel = (span: Span) => {
  const preset = presetOf(span);
  return preset ? `${preset.label} · ${span.w}×${span.h}` : `${span.w} × ${span.h}`;
};

/** Las cifras caben en 3x3 casillas; los graficos necesitan al menos 4x3 para no cortarse. */
const FIGURES: readonly string[] = ["kpi", "spark", "ring", "shortcut"];
export function minSpan(chart: ChartType): Span {
  return FIGURES.includes(chart) ? { w: 3, h: 3 } : { w: 4, h: 3 };
}

export function spanFits(chart: ChartType, span: Span): boolean {
  const min = minSpan(chart);
  return span.w >= min.w && span.h >= min.h && span.w <= GRID.cols && span.h <= GRID.maxRows;
}

/** Ajusta un tamaño a la rejilla (casillas enteras hasta el maximo) y al minimo que necesita el grafico. */
export function clampSpan(chart: ChartType, span: Span): Span {
  const min = minSpan(chart);
  return {
    w: Math.min(GRID.cols, Math.max(min.w, Math.round(span.w))),
    h: Math.min(GRID.maxRows, Math.max(min.h, Math.round(span.h))),
  };
}

// ---------------------------------------------------------------------------
// Metricas
// ---------------------------------------------------------------------------

export const GROUPS = ["agenda", "pacientes", "finanzas", "tratamientos", "operacion", "clinico", "crm", "equipo", "herramientas"] as const;
export type MetricGroup = (typeof GROUPS)[number];

export const GROUP_LABEL: Record<MetricGroup, string> = {
  agenda: "Agenda y citas",
  pacientes: "Pacientes",
  finanzas: "Finanzas y caja",
  tratamientos: "Tratamientos",
  operacion: "Insumos y equipos",
  clinico: "Atención clínica",
  crm: "CRM y comunicación",
  equipo: "Equipo y sucursales",
  herramientas: "Herramientas",
};

export type Unit = "count" | "money" | "percent" | "hours" | "minutes";

/**
 * trend: una cifra del periodo, la del periodo anterior y su evolucion por tramo.
 * snapshot: una cifra de "ahora" que no depende del periodo.
 * breakdown: el total repartido en categorias.
 * list: filas (agenda de hoy, seguimientos vencidos...).
 * tool: no es una metrica; el widget guarda su propio contenido (archivos, acceso directo).
 */
export type MetricShape = "trend" | "snapshot" | "breakdown" | "list" | "tool";

export type MetricDef = {
  id: string;
  label: string;
  group: MetricGroup;
  description: string;
  unit: Unit;
  shape: MetricShape;
  defaultChart: ChartType;
  /** false cuando subir es malo (inasistencias, cobros pendientes...): cambia el color de la variacion. */
  higherIsBetter?: boolean;
  /** Ruta de la app donde se ve el detalle. */
  href?: string;
};

const m = (def: MetricDef) => def;

export const METRICS: MetricDef[] = [
  // Agenda y citas
  m({ id: "appointments", label: "Citas agendadas", group: "agenda", unit: "count", shape: "trend", defaultChart: "area", href: "/agenda", description: "Citas del periodo, sin contar las canceladas." }),
  m({ id: "appointments_completed", label: "Atenciones realizadas", group: "agenda", unit: "count", shape: "trend", defaultChart: "bar", href: "/agenda", description: "Citas que terminaron como completadas." }),
  m({ id: "attendance_rate", label: "Tasa de asistencia", group: "agenda", unit: "percent", shape: "trend", defaultChart: "ring", description: "Completadas sobre completadas más inasistencias." }),
  m({ id: "no_show_rate", label: "Inasistencias", group: "agenda", unit: "percent", shape: "trend", defaultChart: "spark", higherIsBetter: false, description: "Pacientes que no llegaron, sobre las citas que ya pasaron." }),
  m({ id: "cancellation_rate", label: "Cancelaciones", group: "agenda", unit: "percent", shape: "trend", defaultChart: "spark", higherIsBetter: false, description: "Citas canceladas sobre todas las citas del periodo." }),
  m({ id: "confirmation_rate", label: "Citas confirmadas", group: "agenda", unit: "percent", shape: "trend", defaultChart: "ring", description: "Confirmadas o completadas sobre las citas no canceladas." }),
  m({ id: "online_bookings", label: "Reservas online", group: "agenda", unit: "count", shape: "trend", defaultChart: "spark", href: "/configuracion", description: "Citas que el paciente reservó solo, desde el link o el portal." }),
  m({ id: "appointments_by_status", label: "Estado de las citas", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Agendadas, confirmadas, completadas, canceladas e inasistencias." }),
  m({ id: "appointments_by_source", label: "Origen de las citas", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Reservas online frente a citas agendadas por el equipo." }),
  m({ id: "appointments_by_doctor", label: "Citas por profesional", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "hbar", description: "Ocupación de cada profesional en el periodo." }),
  m({ id: "hours_by_box", label: "Horas reservadas por box", group: "agenda", unit: "hours", shape: "breakdown", defaultChart: "hbar", href: "/configuracion/boxes", description: "Uso de cada box, en horas de cita." }),
  m({ id: "appointments_by_weekday", label: "Días con más citas", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "bar", description: "Citas no canceladas por día de la semana." }),
  m({ id: "appointments_by_hour", label: "Horas punta", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "bar", description: "Citas no canceladas por hora de inicio." }),
  m({ id: "arrivals", label: "Llegadas a sala", group: "agenda", unit: "count", shape: "trend", defaultChart: "spark", description: "Pacientes que recepción marcó como llegados." }),
  m({ id: "arrival_delay", label: "Atraso promedio de llegada", group: "agenda", unit: "minutes", shape: "trend", defaultChart: "spark", higherIsBetter: false, description: "Minutos entre la hora de la cita y la llegada (0 si llegó antes)." }),
  m({ id: "appointments_today", label: "Citas de hoy", group: "agenda", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/agenda", description: "Citas de hoy que no se cancelaron." }),
  m({ id: "appointments_week", label: "Citas de la semana", group: "agenda", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/agenda", description: "Citas de esta semana (lunes a domingo) que no se cancelaron." }),
  // 1.3: antes «Próximamente»
  m({ id: "waitlist_recovered", label: "Cupos recuperados con la lista de espera", group: "agenda", unit: "count", shape: "trend", defaultChart: "spark", href: "/agenda", description: "Horas que se liberaron y que un paciente de la lista de espera aceptó en el periodo, por fecha de aceptación." }),
  m({ id: "waitlist_active", label: "Pacientes en lista de espera", group: "agenda", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/agenda", description: "Pacientes esperando una hora hoy (activos o con una oferta enviada)." }),
  m({ id: "self_rescheduled", label: "Citas reagendadas por el paciente", group: "agenda", unit: "count", shape: "trend", defaultChart: "spark", href: "/agenda", description: "Citas que el propio paciente cambió de hora en el periodo, desde el enlace o el portal." }),
  m({ id: "confirmations_by_channel", label: "Confirmaciones por canal", group: "agenda", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/agenda", description: "Citas del periodo confirmadas, según por dónde confirmó: enlace, portal, WhatsApp o recepción." }),
  m({ id: "group_sessions", label: "Sesiones grupales", group: "agenda", unit: "count", shape: "trend", defaultChart: "bar", href: "/agenda", description: "Sesiones grupales del periodo que no se cancelaron, por fecha de la sesión." }),
  m({ id: "agenda_today", label: "Agenda de hoy", group: "agenda", unit: "count", shape: "list", defaultChart: "list", href: "/agenda", description: "Citas de hoy en orden de hora, con su estado." }),
  m({ id: "kine_room", label: "Sala kine ahora", group: "agenda", unit: "count", shape: "list", defaultChart: "list", href: "/sala-kine", description: "Quién está en sala, quién falta por llegar y qué sesiones quedaron sin cerrar." }),
  m({ id: "upcoming_events", label: "Próximos eventos", group: "agenda", unit: "count", shape: "list", defaultChart: "list", href: "/eventos", description: "Eventos de los próximos 30 días con inscritos, cupos y cuántos llegaron la última vez." }),

  // Pacientes
  m({ id: "new_patients", label: "Pacientes nuevos", group: "pacientes", unit: "count", shape: "trend", defaultChart: "spark", href: "/pacientes", description: "Fichas creadas en el periodo." }),
  m({ id: "active_patients", label: "Pacientes activos", group: "pacientes", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/pacientes", description: "Pacientes con ficha activa hoy." }),
  m({ id: "attended_patients", label: "Pacientes atendidos", group: "pacientes", unit: "count", shape: "trend", defaultChart: "line", description: "Pacientes distintos con al menos una atención completada." }),
  m({ id: "returning_rate", label: "Pacientes que vuelven", group: "pacientes", unit: "percent", shape: "trend", defaultChart: "ring", description: "Atendidos que ya se habían atendido antes en la sede." }),
  m({ id: "patients_by_gender", label: "Pacientes por género", group: "pacientes", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Pacientes activos según el género de la ficha." }),
  m({ id: "patients_by_age", label: "Pacientes por edad", group: "pacientes", unit: "count", shape: "breakdown", defaultChart: "bar", description: "Pacientes activos por tramo de edad." }),
  m({ id: "nps_by_doctor", label: "NPS por profesional", group: "pacientes", unit: "count", shape: "list", defaultChart: "list", href: "/reportes", description: "NPS de las encuestas respondidas en el periodo por cada profesional: % que recomienda (9-10) menos % que no (0-6)." }),
  m({ id: "google_reviews", label: "Reseñas de Google", group: "pacientes", unit: "count", shape: "list", defaultChart: "list", href: "/crm/reputacion", description: "Nota promedio y total de reseñas de la ficha de Google de la sede, nuevas del mes y las últimas reseñas, según la última sincronización (diaria). Con el respaldo público se marca «dato público»." }),
  m({ id: "review_feedback", label: "Opiniones de la solicitud de reseñas", group: "pacientes", unit: "count", shape: "trend", defaultChart: "spark", href: "/crm/reputacion", description: "Opiniones que dejaron los pacientes al pedirles una reseña de Google, enviadas en el periodo." }),
  m({ id: "consents_by_status", label: "Consentimientos firmados y pendientes", group: "pacientes", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Consentimientos enviados en el periodo: firmados, pendientes, vencidos sin firmar y anulados." }),
  m({ id: "portal_accounts", label: "Cuentas del portal", group: "pacientes", unit: "count", shape: "trend", defaultChart: "spark", href: "/configuracion/portal", description: "Pacientes que crearon su cuenta en el portal." }),

  // Finanzas y caja
  m({ id: "revenue", label: "Ingresos", group: "finanzas", unit: "money", shape: "trend", defaultChart: "area", description: "Todo lo que entró: cobros, convenios que pagaron y otros ingresos, menos las devoluciones. Es la misma cifra de Reportes." }),
  m({ id: "pending_payments", label: "Por cobrar hoy", group: "finanzas", unit: "money", shape: "trend", defaultChart: "spark", higherIsBetter: false, href: "/caja", description: "Lo que deben los pacientes hoy, sin importar cuándo se atendieron." }),
  m({ id: "avg_ticket", label: "Ticket promedio", group: "finanzas", unit: "money", shape: "trend", defaultChart: "spark", description: "Monto promedio de cada pago cobrado en la caja." }),
  m({ id: "revenue_by_treatment", label: "Ingresos por tratamiento", group: "finanzas", unit: "money", shape: "breakdown", defaultChart: "hbar", description: "Lo cobrado, repartido por servicio." }),
  m({ id: "revenue_by_doctor", label: "Ingresos por profesional", group: "finanzas", unit: "money", shape: "breakdown", defaultChart: "hbar", description: "Lo cobrado, repartido por el profesional de cada servicio." }),
  m({ id: "payment_status", label: "Estado de pago de las citas", group: "finanzas", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Citas no canceladas pagadas, pendientes o exentas." }),
  m({ id: "online_payments", label: "Pagos en línea", group: "finanzas", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/caja/en-linea", description: "Pagos en línea creados en el periodo (abonos de reserva y cuentas pagadas desde el portal), según si se aprobaron, tuvieron devolución, siguen pendientes o se rechazaron o vencieron." }),
  m({ id: "cash_income", label: "Ingresos de caja", group: "finanzas", unit: "money", shape: "trend", defaultChart: "bar", description: "Cobros e ingresos manuales de la caja, menos devoluciones." }),
  m({ id: "cash_expense", label: "Egresos de caja", group: "finanzas", unit: "money", shape: "trend", defaultChart: "bar", higherIsBetter: false, description: "Gastos pagados desde la caja. Los retiros a banco no cuentan como gasto." }),
  m({ id: "cash_net", label: "Saldo de caja", group: "finanzas", unit: "money", shape: "trend", defaultChart: "line", description: "Ingresos menos egresos de la caja." }),
  m({ id: "expenses_by_cost_center", label: "Gastos por centro de costo", group: "finanzas", unit: "money", shape: "breakdown", defaultChart: "hbar", href: "/caja/gastos", description: "Gastos no anulados con fecha en el periodo, sumados por centro de costo." }),
  m({ id: "cash_projection", label: "Proyección de caja a 30 días", group: "finanzas", unit: "money", shape: "snapshot", defaultChart: "kpi", href: "/caja/flujo", description: "Lo que se espera que entre menos lo que hay que pagar en los próximos 30 días: citas por la asistencia histórica, cobros a convenios y gastos por pagar." }),
  m({ id: "cash_count_by_shift", label: "Arqueo por caja y turno", group: "finanzas", unit: "money", shape: "list", defaultChart: "list", href: "/caja", description: "Turnos cerrados en el periodo, con lo contado frente a lo esperado y la diferencia." }),
  m({ id: "sales_by_agreement", label: "Ventas por convenio", group: "finanzas", unit: "money", shape: "breakdown", defaultChart: "hbar", href: "/reportes/convenios", description: "Lo que pagan los convenios en los cobros del periodo (no anulados), por convenio." }),
  m({ id: "payouts", label: "Honorarios de profesionales", group: "finanzas", unit: "money", shape: "trend", defaultChart: "bar", href: "/liquidaciones", description: "Líquido a pagar en las boletas de honorarios de los meses del periodo." }),
  m({ id: "invoices_by_status", label: "Boletas de honorarios", group: "finanzas", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/liquidaciones", description: "Boletas de los meses del periodo por estado." }),

  // Tratamientos
  m({ id: "treatments_performed", label: "Prestaciones realizadas", group: "tratamientos", unit: "count", shape: "trend", defaultChart: "bar", href: "/configuracion/tratamientos", description: "Tratamientos registrados a pacientes." }),
  m({ id: "top_treatments", label: "Tratamientos más realizados", group: "tratamientos", unit: "count", shape: "breakdown", defaultChart: "hbar", href: "/configuracion/tratamientos", description: "Los servicios que más se hicieron en el periodo." }),
  m({ id: "fonasa_codes", label: "Prestaciones por código Fonasa", group: "tratamientos", unit: "count", shape: "breakdown", defaultChart: "table", description: "Prestaciones con código Fonasa MLE, agrupadas por código." }),
  m({ id: "new_plans", label: "Planes de tratamiento nuevos", group: "tratamientos", unit: "count", shape: "trend", defaultChart: "spark", href: "/seguimiento", description: "Planes creados en el periodo." }),
  m({ id: "plans_by_status", label: "Planes por estado", group: "tratamientos", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/seguimiento", description: "Planes creados en el periodo: activos, completados y cancelados." }),
  m({ id: "active_plans", label: "Planes activos", group: "tratamientos", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/seguimiento", description: "Planes de tratamiento en curso hoy." }),
  m({ id: "patients_without_next", label: "Pacientes sin próxima sesión", group: "tratamientos", unit: "count", shape: "list", defaultChart: "list", href: "/seguimiento", description: "A quién llamar: tienen un tratamiento activo y ninguna hora agendada." }),

  // Atencion clinica
  m({ id: "clinical_visits", label: "Citas clínicas iniciadas", group: "clinico", unit: "count", shape: "trend", defaultChart: "line", description: "Atenciones abiertas en la consulta guiada." }),
  m({ id: "clinical_records", label: "Registros clínicos", group: "clinico", unit: "count", shape: "trend", defaultChart: "bar", description: "Formularios clínicos completados en la ficha." }),
  m({ id: "observations", label: "Mediciones registradas", group: "clinico", unit: "count", shape: "trend", defaultChart: "spark", description: "Signos vitales y otras observaciones (HL7 FHIR)." }),
  m({ id: "imaging", label: "Exámenes e imágenes", group: "clinico", unit: "count", shape: "trend", defaultChart: "spark", description: "Exámenes e imágenes subidos a la ficha." }),
  m({ id: "imaging_by_status", label: "Exámenes por estado", group: "clinico", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Exámenes del periodo según su estado." }),
  m({ id: "lab_orders", label: "Órdenes de laboratorio", group: "clinico", unit: "count", shape: "breakdown", defaultChart: "donut", description: "Órdenes de exámenes creadas en el periodo, según si están solicitadas, enviadas, con resultado o revisadas." }),
  m({ id: "prescriptions_issued", label: "Recetas emitidas", group: "clinico", unit: "count", shape: "trend", defaultChart: "bar", description: "Recetas emitidas en PDF en el periodo, sin contar las anuladas (cada una con su número correlativo)." }),
  m({ id: "adverse_events", label: "Incidentes", group: "clinico", unit: "count", shape: "breakdown", defaultChart: "bar", href: "/eventos-adversos", higherIsBetter: false, description: "Incidentes con pacientes ocurridos en el periodo, por gravedad." }),

  // Insumos y equipos
  m({ id: "supplies_running_out", label: "Insumos que se acaban", group: "operacion", unit: "count", shape: "list", defaultChart: "list", href: "/inventario", description: "Qué falta y para cuántos días queda, según lo que se usó en los últimos 90 días." }),
  m({ id: "supply_spend", label: "Gasto en insumos", group: "operacion", unit: "money", shape: "trend", defaultChart: "spark", higherIsBetter: false, href: "/inventario", description: "Lo que costaron las entradas de insumos del periodo. Solo cuenta las que tienen el costo anotado." }),
  m({ id: "inventory_alerts", label: "Alertas de inventario", group: "operacion", unit: "count", shape: "list", defaultChart: "list", href: "/inventario", description: "Productos agotados, bajo el mínimo o con lotes vencidos o por vencer en 30 días, hoy." }),
  m({ id: "equipment_status", label: "Semáforo de equipos", group: "operacion", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/configuracion/recursos", description: "Equipos con la mantención al día, por vencer en 7 días o vencida. Es una foto de hoy, no del periodo." }),
  m({ id: "maintenance_cost", label: "Costo de mantención", group: "operacion", unit: "money", shape: "trend", defaultChart: "spark", higherIsBetter: false, href: "/configuracion/recursos", description: "Lo que costaron las mantenciones y reparaciones hechas en el periodo." }),
  m({ id: "maintenances", label: "Mantenciones hechas", group: "operacion", unit: "count", shape: "trend", defaultChart: "bar", href: "/configuracion/recursos", description: "Mantenciones de equipos y recursos realizadas en el periodo." }),

  // CRM y comunicacion
  m({ id: "new_leads", label: "Interesados nuevos", group: "crm", unit: "count", shape: "trend", defaultChart: "spark", href: "/crm/interesados", description: "Contactos que entraron al CRM." }),
  m({ id: "lead_conversion", label: "Interesados que se vuelven pacientes", group: "crm", unit: "percent", shape: "trend", defaultChart: "ring", href: "/crm/interesados", description: "Interesados del periodo que ya pasaron a paciente." }),
  m({ id: "leads_by_channel", label: "Interesados por canal", group: "crm", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/crm/interesados", description: "Por dónde llegaron los interesados del periodo." }),
  m({ id: "pipeline_by_stage", label: "Interesados por etapa", group: "crm", unit: "count", shape: "breakdown", defaultChart: "hbar", href: "/crm/interesados", description: "Interesados abiertos hoy en cada columna del CRM." }),
  m({ id: "leads_by_temperature", label: "Interesados por temperatura IA", group: "crm", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/crm/interesados", description: "Interesados abiertos según la temperatura que asignó la IA." }),
  m({ id: "pipeline_value", label: "Valor de ventas abiertas", group: "crm", unit: "money", shape: "snapshot", defaultChart: "kpi", href: "/crm/interesados", description: "Suma del presupuesto estimado de los interesados abiertos." }),
  m({ id: "projected_revenue", label: "Ingresos proyectados", group: "crm", unit: "money", shape: "breakdown", defaultChart: "bar", href: "/crm/interesados", description: "Cuánto vas a ganar: valor de las oportunidades abiertas ponderado por la probabilidad de su etapa, este mes y el siguiente (según su fecha de seguimiento)." }),
  m({ id: "leads_by_priority", label: "Interesados por prioridad", group: "crm", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/crm/interesados", description: "Interesados abiertos según su prioridad: urgente, alta, media y baja." }),
  m({ id: "campaign_results", label: "Resultados de campañas", group: "crm", unit: "count", shape: "list", defaultChart: "list", href: "/crm/campanas", description: "Campañas de correo activas o recientes con enviados, aperturas y clics." }),
  m({ id: "overdue_followups", label: "Seguimientos vencidos", group: "crm", unit: "count", shape: "list", defaultChart: "list", href: "/crm/interesados", description: "Interesados abiertos con la fecha de seguimiento ya pasada." }),
  m({ id: "crm_messages", label: "Mensajes del CRM", group: "crm", unit: "count", shape: "trend", defaultChart: "bar", href: "/crm/interesados", description: "Mensajes enviados y recibidos con los interesados." }),
  m({ id: "messages_by_direction", label: "Mensajes recibidos y enviados", group: "crm", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/crm/interesados", description: "Cuántos mensajes llegaron y cuántos respondió el equipo." }),
  m({ id: "response_time", label: "Tiempo de respuesta", group: "crm", unit: "minutes", shape: "trend", defaultChart: "spark", higherIsBetter: false, href: "/crm/interesados", description: "Minutos promedio entre que un interesado escribe y el equipo le responde, en las respuestas del periodo." }),
  m({ id: "meta_messages", label: "Mensajes de WhatsApp, Instagram y Messenger", group: "crm", unit: "count", shape: "trend", defaultChart: "bar", href: "/crm/conversaciones", description: "Mensajes recibidos y enviados en la bandeja de entrada del periodo." }),

  // Equipo y operacion
  m({ id: "professionals", label: "Profesionales activos", group: "equipo", unit: "count", shape: "snapshot", defaultChart: "kpi", href: "/equipo", description: "Profesionales con acceso activo a la sede." }),
  m({ id: "branch_comparison", label: "Comparación de sucursales", group: "equipo", unit: "money", shape: "list", defaultChart: "list", href: "/sucursales", description: "Ingresos y ocupación de cada sucursal en los últimos 30 días, contra los 30 anteriores." }),
  m({ id: "hours_by_doctor", label: "Horas atendidas por profesional", group: "equipo", unit: "hours", shape: "breakdown", defaultChart: "hbar", description: "Horas de citas completadas de cada profesional." }),
  m({ id: "alerts_by_type", label: "Alertas internas por tipo", group: "equipo", unit: "count", shape: "breakdown", defaultChart: "hbar", href: "/notificaciones", description: "Choques, llegadas, cobros, cancelaciones y otras alertas del periodo." }),
  m({ id: "pending_tasks", label: "Tareas pendientes", group: "equipo", unit: "count", shape: "list", defaultChart: "list", href: "/tareas", description: "Tareas abiertas de la sede, las vencidas primero." }),
  m({ id: "pending_vacations", label: "Vacaciones por aprobar", group: "equipo", unit: "count", shape: "list", defaultChart: "list", href: "/vacaciones", description: "Solicitudes de vacaciones que esperan respuesta." }),
  m({ id: "automation_runs", label: "Automatizaciones", group: "equipo", unit: "count", shape: "breakdown", defaultChart: "donut", href: "/crm/automatizaciones", description: "Ejecuciones del periodo de las tareas automáticas de citas y de los flujos del CRM, por resultado." }),
];

// Herramientas: no se calculan en el servidor, guardan su contenido en el propio widget.
METRICS.push(
  m({ id: "files", label: "Archivos", group: "herramientas", unit: "count", shape: "tool", defaultChart: "files", description: "Sube imágenes, PDF, planillas y otros archivos para tenerlos a mano en el panel." }),
  m({ id: "shortcut", label: "Acceso directo", group: "herramientas", unit: "count", shape: "tool", defaultChart: "shortcut", description: "Un botón con icono hacia la sección que más usas." })
);

export const METRIC_BY_ID = new Map(METRICS.map((def) => [def.id, def]));

/** Las herramientas no piden datos al servidor. */
export const isTool = (metric: string) => METRIC_BY_ID.get(metric)?.shape === "tool";

/** Graficos que admite una metrica, segun lo que devuelve. */
export function chartsFor(def: MetricDef): ChartType[] {
  switch (def.shape) {
    case "trend":
      return def.unit === "percent"
        ? ["ring", "kpi", "spark", "line", "area", "bar", "table"]
        : ["kpi", "spark", "line", "area", "bar", "table"];
    case "snapshot":
      return ["kpi"];
    case "breakdown":
      return ["donut", "stack", "hbar", "bar", "table", "kpi"];
    case "list":
      return ["list"];
    case "tool":
      return [def.defaultChart];
  }
}

/** Solo las cifras se pueden medir contra una meta. */
export const supportsGoal = (def: MetricDef) => def.shape === "trend" || def.shape === "snapshot";

// ---------------------------------------------------------------------------
// Resultado de una metrica (lo que devuelve /api/dashboard/widgets)
// ---------------------------------------------------------------------------

export type SeriesPoint = { label: string; value: number };
export type BreakdownItem = { label: string; value: number; color?: string };
export type ListRow = { id: string; primary: string; secondary?: string; meta?: string; status?: { label: string; tone: "ok" | "warn" | "off" | "err" | "info" } };

/** `unavailable`: no hay de dónde leer (por ejemplo, la bandeja sin MongoDB): el widget dice «Sin datos» con ese motivo. */
export type MetricResult = { unavailable?: string } & (
  | { shape: "trend"; value: number; previous: number | null; series: SeriesPoint[]; previousSeries?: SeriesPoint[] }
  | { shape: "snapshot"; value: number }
  | { shape: "breakdown"; total: number; items: BreakdownItem[] }
  | { shape: "list"; total: number; rows: ListRow[] }
);

// ---------------------------------------------------------------------------
// Diseño guardado
// ---------------------------------------------------------------------------

export type WidgetConfig = {
  id: string;
  metric: string;
  chart: ChartType;
  /** Ancho en columnas (1 a 12) y alto en filas (1 a 24) de la rejilla. */
  w: number;
  h: number;
  /**
   * Casilla de la esquina superior izquierda (columna 0 a 11, fila desde 0). Todos los widgets de un diseño
   * guardado la tienen; null solo en los recien creados, que se ubican en el primer lugar libre.
   */
  x?: number | null;
  y?: number | null;
  /** Periodo propio del widget; null usa el del panel. */
  period: PeriodKey | null;
  title: string | null;
  /** Meta para el semaforo (solo cifras). */
  goal: number | null;
  /** Icono elegido por el admin. Ausente o null: el icono por defecto de la metrica. */
  icon?: WidgetIcon | null;
  /** Widget "Archivos": lo que se subio. */
  files?: StoredFile[];
  /** Widget "Archivos": visor grande (imagenes y PDF de a uno) o lista. Ausente: visor si hay algo que mostrar. */
  filesView?: "viewer" | "list";
  /** Widget "Acceso directo": a donde lleva. */
  link?: { href: string; label: string } | null;
  /** Widget personalizado: filtra la metrica por profesional, sede o etapa del pipeline. */
  filters?: WidgetFilters | null;
};

export type WidgetFilters = { doctorId?: string | null; clinicId?: string | null; stageId?: string | null };

/** Metricas que se pueden filtrar por profesional (las de citas y cobros de citas). */
export const DOCTOR_FILTERABLE: ReadonlySet<string> = new Set([
  "prescriptions_issued",
  "appointments", "appointments_completed", "attendance_rate", "no_show_rate", "cancellation_rate", "confirmation_rate",
  "appointments_by_status", "appointments_by_weekday", "appointments_by_hour", "appointments_today", "appointments_week",
  "agenda_today", "attended_patients", "revenue", "avg_ticket", "revenue_by_treatment", "pending_payments",
  "waitlist_recovered", "waitlist_active", "self_rescheduled", "confirmations_by_channel", "group_sessions", "lab_orders",
]);
/** Metricas que se pueden filtrar por etapa del pipeline. */
export const STAGE_FILTERABLE: ReadonlySet<string> = new Set([
  "new_leads", "lead_conversion", "leads_by_channel", "leads_by_priority", "pipeline_value", "projected_revenue", "overdue_followups",
  "response_time",
]);

export const hasFilters = (f: WidgetFilters | null | undefined) => Boolean(f && (f.doctorId || f.clinicId || f.stageId));
/** Llave estable de un filtro, para pedir y guardar en cache los datos de cada combinacion. */
export const filterKey = (f: WidgetFilters | null | undefined) => (hasFilters(f) ? `${f!.clinicId ?? ""}|${f!.doctorId ?? ""}|${f!.stageId ?? ""}` : "");

export const ICON_COLORS = ["turquesa", "oscuro", "marino", "aqua", "ambar", "rojo", "gris"] as const;
export type IconColor = (typeof ICON_COLORS)[number];
export const ICON_SIZES = ["sm", "md", "lg"] as const;
export type IconSize = (typeof ICON_SIZES)[number];
/** name: nombre de un icono de Lucide en kebab-case ("calendar-check"). */
export type WidgetIcon = { name: string; color: IconColor; size: IconSize };

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_WIDGET = 50;
/** local: en el disco del servidor (desarrollo). cloudinary: en la nube, como el resto de archivos del SaaS. */
export type StoredFile = {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
  storage: "local" | "cloudinary";
  /** Ruta en el disco o public_id de Cloudinary, para reemplazar y borrar. */
  key: string;
  resourceType?: "image" | "raw" | "video";
  uploadedAt: string;
  /** Se muestra en miniatura dentro del widget (imagenes y PDF). */
  pinned?: boolean;
};

export type DashboardLayout = { version: 4; period: PeriodKey; widgets: WidgetConfig[] };

export const MAX_WIDGETS = 100;

const widgetBase = {
  id: z.string().min(1).max(40),
  metric: z.string().refine((id) => METRIC_BY_ID.has(id), "Métrica desconocida."),
  chart: z.enum(CHARTS),
  period: z.enum(PERIODS).nullable(),
  title: z.string().trim().max(80).nullable(),
  goal: z.number().finite().nullable(),
};

const iconSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]{1,60}$/),
  color: z.enum(ICON_COLORS),
  size: z.enum(ICON_SIZES),
});
const fileSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().trim().min(1).max(160),
  mime: z.string().max(120),
  size: z.number().int().min(0).max(MAX_FILE_BYTES),
  url: z.string().max(600),
  storage: z.enum(["local", "cloudinary"]),
  key: z.string().max(400),
  resourceType: z.enum(["image", "raw", "video"]).optional(),
  uploadedAt: z.string().max(40),
  pinned: z.boolean().optional(),
});
const linkSchema = z.object({ href: z.string().regex(/^\/(?!\/)[\w\-/]*(\?[\w\-=&]+)?$/).max(120), label: z.string().trim().min(1).max(60) });
const idRef = z.string().regex(/^[\w-]{1,60}$/).nullable().optional();
const filtersSchema = z.object({ doctorId: idRef, clinicId: idRef, stageId: idRef });

const widgetSchema = z.object({
  ...widgetBase,
  icon: iconSchema.nullable().optional(),
  files: z.array(fileSchema).max(MAX_FILES_PER_WIDGET).optional(),
  filesView: z.enum(["viewer", "list"]).optional(),
  link: linkSchema.nullable().optional(),
  filters: filtersSchema.nullable().optional(),
  w: z.number().int().min(1).max(GRID.cols),
  h: z.number().int().min(1).max(GRID.maxRows),
  x: z.number().int().min(0).max(GRID.cols - 1).nullable().optional(),
  y: z.number().int().min(0).max(2000).nullable().optional(),
});

export const layoutSchema = z.object({
  version: z.literal(4),
  period: z.enum(PERIODS),
  widgets: z.array(widgetSchema).max(MAX_WIDGETS),
});

/** Version 1: ancho de 1 a 12 columnas y alto libre. */
const v1WidgetSchema = z.object({ ...widgetBase, w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(8) });
/** Version 2: tamaños fijos con nombre, en la grilla de 4 columnas. */
const V2_SIZES = { s: [1, 1], m: [2, 1], l: [2, 2], full: [4, 1], xl: [4, 2] } as const;
const v2WidgetSchema = z.object({ ...widgetBase, size: z.enum(["s", "m", "l", "full", "xl"]) });
/** Version 3: grilla de 4 columnas con filas de 176 px. Cada celda de entonces son 3x3 casillas de ahora. */
const v3WidgetSchema = widgetSchema.extend({
  w: z.number().int().min(1).max(4),
  h: z.number().int().min(1).max(4),
  x: z.number().int().min(0).max(3).nullable().optional(),
  y: z.number().int().min(0).max(200).nullable().optional(),
});
const TRES = 3;

/** Ajusta un widget a lo que admite su metrica: grafico valido, un tamaño que ese grafico admita y una casilla dentro de la rejilla. */
export function normalizeWidget(widget: WidgetConfig): WidgetConfig {
  const def = METRIC_BY_ID.get(widget.metric);
  if (!def) return widget;
  const charts = chartsFor(def);
  const chart = charts.includes(widget.chart) ? widget.chart : def.defaultChart;
  const span = clampSpan(chart, widget);
  // Si crecio hacia la derecha y ya no cabe, se corre a la izquierda en vez de salirse de la rejilla.
  const placed = widget.x != null && widget.y != null;
  const x = placed ? Math.min(Math.max(0, widget.x!), GRID.cols - span.w) : null;
  const y = placed ? Math.max(0, widget.y!) : null;
  const f = widget.filters;
  const filters = f && !isTool(widget.metric)
    ? { clinicId: f.clinicId ?? null, doctorId: DOCTOR_FILTERABLE.has(widget.metric) ? f.doctorId ?? null : null, stageId: STAGE_FILTERABLE.has(widget.metric) ? f.stageId ?? null : null }
    : null;
  return { ...widget, chart, ...span, x, y, goal: supportsGoal(def) ? widget.goal : null, filters: hasFilters(filters) ? filters : null };
}

/** Ordena por fila y columna (el orden de lectura) y da casilla a los que no la tienen. */
export function placeLayout(layout: DashboardLayout, compact = false): DashboardLayout {
  const placed = placeAll(layout.widgets, GRID.cols);
  const widgets = (compact ? compacta(placed, null) : placed).slice().sort((a, b) => a.y - b.y || a.x - b.x);
  return { ...layout, widgets };
}

/**
 * Lee un diseño guardado de cualquier version. Los widgets que ya no son validos (metrica eliminada,
 * datos rotos) se descartan en vez de romper el panel. Devuelve null si no hay nada aprovechable.
 * Los de la grilla de 4 columnas (versiones 1 a 3) pasan a la rejilla de 12: cada celda son 3x3 casillas.
 */
export function readLayout(raw: unknown): DashboardLayout | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { widgets?: unknown }).widgets)) return null;
  const version = (raw as { version?: unknown }).version;
  const period = z.enum(PERIODS).safeParse((raw as { period?: unknown }).period);
  const widgets: WidgetConfig[] = [];
  for (const item of (raw as { widgets: unknown[] }).widgets.slice(0, MAX_WIDGETS)) {
    if (version === 1) {
      const v1 = v1WidgetSchema.safeParse(item);
      if (!v1.success) continue;
      // Ya eran 12 columnas; el alto viejo: hasta 3 filas es una celda, hasta 5 son dos y mas, tres.
      const { w, h, ...rest } = v1.data;
      widgets.push(normalizeWidget({ ...rest, w, h: (h >= 6 ? 3 : h >= 4 ? 2 : 1) * TRES, x: null, y: null }));
      continue;
    }
    if (version === 2) {
      const v2 = v2WidgetSchema.safeParse(item);
      if (!v2.success) continue;
      const { size, ...rest } = v2.data;
      const [w, h] = V2_SIZES[size];
      widgets.push(normalizeWidget({ ...rest, w: w * TRES, h: h * TRES, x: null, y: null }));
      continue;
    }
    if (version === 3) {
      const v3 = v3WidgetSchema.safeParse(item);
      if (!v3.success) continue;
      const { w, h, x, y, ...rest } = v3.data;
      const pinned = x != null && y != null;
      widgets.push(normalizeWidget({ ...rest, w: w * TRES, h: h * TRES, x: pinned ? x * TRES : null, y: pinned ? y * TRES : null }));
      continue;
    }
    const current = widgetSchema.safeParse(item);
    if (current.success) widgets.push(normalizeWidget(current.data));
  }
  // Los diseños viejos fluian en orden y podian dejar huecos: al pasar a la rejilla, todo sube.
  return placeLayout({ version: 4, period: period.success ? period.data : "month", widgets }, version !== 4);
}

/** Tamaño con que entra un widget nuevo de cada grafico, en casillas. */
export const DEFAULT_SPAN: Record<ChartType, Span> = {
  kpi: { w: 3, h: 3 },
  spark: { w: 6, h: 3 },
  ring: { w: 3, h: 3 },
  line: { w: 6, h: 6 },
  area: { w: 12, h: 3 },
  bar: { w: 6, h: 6 },
  hbar: { w: 6, h: 6 },
  donut: { w: 6, h: 6 },
  stack: { w: 6, h: 6 },
  table: { w: 6, h: 6 },
  list: { w: 6, h: 6 },
  files: { w: 6, h: 6 },
  shortcut: { w: 3, h: 3 },
};

let seq = 0;
export function newWidget(metric: string, chart?: ChartType, span?: Span): WidgetConfig {
  const def = METRIC_BY_ID.get(metric);
  const type = chart ?? def?.defaultChart ?? "kpi";
  seq += 1;
  return normalizeWidget({
    id: `w${Date.now().toString(36)}${seq}`,
    metric,
    chart: type,
    ...(span ?? DEFAULT_SPAN[type]),
    x: null,
    y: null,
    period: null,
    title: null,
    goal: null,
  });
}

/** Un widget del diseño por defecto: casilla (x, y) y tamaño en la rejilla de 12 columnas. */
const w = (id: string, metric: string, chart: ChartType, x: number, y: number, cols: number, rows: number): WidgetConfig => ({
  id,
  metric,
  chart,
  w: cols,
  h: rows,
  x,
  y,
  period: null,
  title: null,
  goal: null,
});

/** Lo que ve un admin la primera vez: las cifras de la demo y lo mas pedido del tablero. */
export const DEFAULT_LAYOUT: DashboardLayout = {
  version: 4,
  period: "month",
  widgets: [
    w("d1", "appointments", "spark", 0, 0, 6, 3),
    w("d2", "revenue", "spark", 6, 0, 6, 3),
    w("d3", "new_patients", "kpi", 0, 3, 3, 3),
    w("d4", "new_leads", "kpi", 3, 3, 3, 3),
    w("d5", "attendance_rate", "ring", 6, 3, 3, 3),
    w("d6", "no_show_rate", "kpi", 9, 3, 3, 3),
    w("d7", "appointments", "area", 0, 6, 6, 6),
    w("d8", "appointments_by_status", "donut", 6, 6, 6, 6),
    w("d9", "agenda_today", "list", 0, 12, 6, 6),
    w("d10", "appointments_by_doctor", "hbar", 6, 12, 6, 6),
    w("d11", "revenue_by_treatment", "hbar", 0, 18, 12, 3),
    w("d12", "pipeline_by_stage", "hbar", 0, 21, 6, 6),
    w("d13", "cash_net", "line", 6, 21, 6, 6),
    w("d14", "supplies_running_out", "list", 0, 27, 6, 6),
    w("d15", "equipment_status", "donut", 6, 27, 6, 6),
    w("d16", "patients_without_next", "list", 0, 33, 6, 6),
    w("d17", "upcoming_events", "list", 6, 33, 6, 6),
  ],
};

/**
 * Inicio del CRM (mismo motor que la Vista general de Clinica): lo comercial primero. Reemplaza al
 * antiguo inicio fijo y a la pestaña Resumen de Interesados (embudo, canales, prioridad y conversión).
 */
export const DEFAULT_CRM_LAYOUT: DashboardLayout = {
  version: 4,
  period: "month",
  widgets: [
    w("c1", "projected_revenue", "bar", 0, 0, 6, 6),
    w("c2", "revenue", "spark", 6, 0, 6, 3),
    w("c3", "appointments_today", "kpi", 6, 3, 3, 3),
    w("c4", "appointments_week", "kpi", 9, 3, 3, 3),
    w("c5", "new_leads", "spark", 0, 6, 6, 3),
    w("c6", "lead_conversion", "ring", 6, 6, 3, 3),
    w("c7", "pipeline_value", "kpi", 9, 6, 3, 3),
    w("c8", "pipeline_by_stage", "hbar", 0, 9, 6, 6),
    w("c9", "overdue_followups", "list", 6, 9, 6, 6),
    w("c10", "campaign_results", "list", 0, 15, 6, 6),
    w("c11", "pending_tasks", "list", 6, 15, 6, 6),
    w("c12", "leads_by_channel", "donut", 0, 21, 6, 6),
    w("c13", "leads_by_priority", "donut", 6, 21, 6, 6),
  ],
};

export const SCOPES = ["clinica", "crm"] as const;
export type DashboardScope = (typeof SCOPES)[number];
export const isScope = (v: unknown): v is DashboardScope => v === "clinica" || v === "crm";
export const DEFAULT_LAYOUTS: Record<DashboardScope, DashboardLayout> = { clinica: DEFAULT_LAYOUT, crm: DEFAULT_CRM_LAYOUT };

/**
 * Permiso que hace falta para ver cada grupo de metricas en el Inicio del CRM (quien no es admin).
 * null = cualquiera con acceso al CRM. Los grupos que no estan aqui no aparecen en el CRM.
 */
export const CRM_GROUP_PERMISSION: Partial<Record<MetricGroup, string | null>> = {
  crm: "LEADS",
  agenda: "AGENDA",
  finanzas: "CAJA",
  pacientes: "PATIENTS",
  equipo: "TAREAS",
  herramientas: null,
};
/** En el CRM, del grupo Equipo solo van las tareas. */
export const CRM_EXTRA_RULE = (metric: MetricDef) => metric.group !== "equipo" || metric.id === "pending_tasks";

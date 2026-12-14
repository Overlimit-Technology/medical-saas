/**
 * Catálogo del módulo de Tareas (sesión 7). Sin dependencias de servidor: lo usan la API,
 * la pantalla y los tests.
 */

export type TaskTypeKey = "CALL" | "MESSAGE" | "CHARGE" | "CONFIRM" | "RECORD" | "SIGNATURE" | "APPROVAL" | "FOLLOW_UP" | "OTHER";

export const TASK_TYPES: Record<TaskTypeKey, { label: string; plural: string; icon: string }> = {
  CALL: { label: "Llamar", plural: "Llamadas", icon: "Phone" },
  MESSAGE: { label: "Escribir", plural: "Mensajes", icon: "MessageSquare" },
  CHARGE: { label: "Cobrar", plural: "Cobros", icon: "Wallet" },
  CONFIRM: { label: "Confirmar", plural: "Confirmaciones", icon: "CalendarCheck" },
  RECORD: { label: "Ficha", plural: "Fichas", icon: "FilePen" },
  SIGNATURE: { label: "Firma", plural: "Firmas", icon: "Signature" },
  APPROVAL: { label: "Aprobar", plural: "Aprobaciones", icon: "BadgeCheck" },
  FOLLOW_UP: { label: "Seguimiento", plural: "Seguimientos", icon: "Repeat" },
  OTHER: { label: "Otra", plural: "Otras", icon: "Circle" },
};

/**
 * Permiso para ver una tarea. Además de los de src/lib/permissions hay tres especiales:
 * RECEPCION (Agenda sin ser Profesional), CAJA (canUseCaja) y ADMIN.
 */
export type TaskPermission = "AGENDA" | "LEADS" | "CLINICAL_VISITS" | "USERS" | "PATIENTS" | "LIQUIDACIONES" | "RECEPCION" | "CAJA" | "ADMIN";

export type RuleKey =
  | "RESERVA_ONLINE"
  | "CITA_MANANA"
  | "PAGO_VENCIDO"
  | "LEAD_CALIENTE"
  | "FICHA_SIN_CERRAR"
  | "CONSENTIMIENTO_SIN_FIRMAR"
  | "VACACIONES"
  | "LIQUIDACION_LISTA"
  | "ENCUESTA_BAJA"
  | "CONTROL_VENCIDO"
  | "MANTENCION_EQUIPO"
  | "DESEMPENO_BAJA"
  | "STOCK_BAJO"
  | "INSUMO_POR_VENCER";

export type RuleMeta = {
  key: RuleKey;
  label: string;
  /** Qué crea y cuándo se cierra sola, en una frase. */
  description: string;
  /** Para quién (texto para Configuración). */
  audience: string;
  defaultEnabled: boolean;
  type: TaskTypeKey;
  requiredPermission: TaskPermission;
};

export const RULES: RuleMeta[] = [
  {
    key: "RESERVA_ONLINE",
    label: "Reserva online sin confirmar",
    description: "Cuando alguien reserva desde la web, se crea \"Llamar para confirmar\". Se cierra sola al confirmar o cancelar la cita.",
    audience: "Recepción (quien agenda y no es profesional)",
    defaultEnabled: true,
    type: "CALL",
    requiredPermission: "RECEPCION",
  },
  {
    key: "CITA_MANANA",
    label: "Citas de mañana sin confirmar",
    description: "Cada día, una tarea por lote con las citas de mañana por confirmar. Cada cita se marca sola al confirmarla.",
    audience: "Recepción (quien agenda y no es profesional)",
    defaultEnabled: true,
    type: "CONFIRM",
    requiredPermission: "RECEPCION",
  },
  {
    key: "PAGO_VENCIDO",
    label: "Pago vencido",
    description: "Pagos pendientes de hace más de 7 días y citas atendidas de días anteriores sin cobrar. Se cierra sola al cobrar.",
    audience: "Quien maneja la caja",
    defaultEnabled: true,
    type: "CHARGE",
    requiredPermission: "CAJA",
  },
  {
    key: "LEAD_CALIENTE",
    label: "Interesado caliente",
    description: "Interesados urgentes o marcados como calientes sin respuesta en 24 horas: \"Responder hoy\". Se cierra sola al responderle.",
    audience: "Quien atiende Interesados",
    defaultEnabled: true,
    type: "MESSAGE",
    requiredPermission: "LEADS",
  },
  {
    key: "FICHA_SIN_CERRAR",
    label: "Ficha sin cerrar",
    description: "Atenciones de días anteriores que el profesional no cerró. Solo la ve ese profesional (y el administrador). Se cierra sola al cerrar la ficha.",
    audience: "El profesional que atendió",
    defaultEnabled: true,
    type: "RECORD",
    requiredPermission: "CLINICAL_VISITS",
  },
  {
    key: "CONSENTIMIENTO_SIN_FIRMAR",
    label: "Consentimiento sin firmar",
    description: "Consentimientos guardados con la firma vacía. Se cierra sola cuando se firma.",
    audience: "El profesional que lo creó",
    defaultEnabled: true,
    type: "SIGNATURE",
    requiredPermission: "CLINICAL_VISITS",
  },
  {
    key: "VACACIONES",
    label: "Solicitud de vacaciones",
    description: "Cada solicitud pendiente se vuelve \"Responder solicitud\". Se cierra sola al aprobarla o rechazarla.",
    audience: "Quien administra el equipo",
    defaultEnabled: true,
    type: "APPROVAL",
    requiredPermission: "USERS",
  },
  {
    key: "LIQUIDACION_LISTA",
    label: "Liquidación lista",
    description: "Al empezar el mes, \"Cerrar la liquidación del mes pasado\" si hubo atenciones. Se cierra sola al cerrar el mes y avisar.",
    audience: "Quien tiene Liquidaciones",
    defaultEnabled: true,
    type: "APPROVAL",
    requiredPermission: "LIQUIDACIONES",
  },
  {
    key: "ENCUESTA_BAJA",
    label: "Paciente insatisfecho",
    description: "Cuando un paciente pone nota 1 o 2 en la encuesta de satisfacción, \"Llamar a paciente insatisfecho\". Se cierra sola a los 14 días.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "CALL",
    requiredPermission: "ADMIN",
  },
  {
    key: "CONTROL_VENCIDO",
    label: "Control vencido",
    description:
      "Tratamientos con «Control cada N días»: si el paciente pasó ese plazo y no tiene hora agendada, \"Llamar para control\". Se cierra sola al agendarle una hora.",
    audience: "Recepción (quien agenda y no es profesional)",
    defaultEnabled: true,
    type: "CALL",
    requiredPermission: "RECEPCION",
  },
  {
    key: "MANTENCION_EQUIPO",
    label: "Mantención de equipo",
    description:
      "Equipos y salas con «Mantención cada N días»: una semana antes de la fecha, \"Programar mantención\". Se cierra sola al registrar la mantención.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "ADMIN",
  },
  {
    key: "STOCK_BAJO",
    label: "Stock bajo",
    description:
      "Productos del Inventario con «Stock mínimo»: \"Reponer …\" cuando el total queda en el mínimo o bajo él (o se agota). Se cierra sola al registrar la entrada.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "ADMIN",
  },
  {
    key: "INSUMO_POR_VENCER",
    label: "Insumo por vencer",
    description:
      "Lotes del Inventario que vencen en 30 días o menos, o ya vencidos: \"Usar primero\" o \"Dar de baja\". Se cierra sola cuando el lote queda en 0.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "ADMIN",
  },
  {
    key: "DESEMPENO_BAJA",
    label: "Indicador en baja",
    description:
      "Si en los últimos 30 días bajan de forma notable los ingresos, las atenciones, la ocupación, la retención o el ticket promedio, o suben las inasistencias, \"Revisar en Reportes\". Se cierra sola cuando el indicador se recupera.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "FOLLOW_UP",
    requiredPermission: "ADMIN",
  },
];

export const ruleMeta = (key: string) => RULES.find((r) => r.key === key) ?? null;

/** Etiqueta corta de un paciente para títulos de tareas: "Juan P." (mínimo necesario). */
export const shortName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName.trim().split(/\s+/)[0]} ${p.lastName.trim().charAt(0).toUpperCase()}.`;

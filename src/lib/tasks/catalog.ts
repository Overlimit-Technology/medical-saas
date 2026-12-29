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
export type TaskPermission = "AGENDA" | "LEADS" | "CLINICAL_VISITS" | "USERS" | "PATIENTS" | "LIQUIDACIONES" | "RECEPCION" | "CAJA" | "INVENTARIO" | "ADMIN";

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
  | "INSUMO_POR_VENCER"
  | "CONTEO_INSUMOS"
  | "PUBLICAR_REDES";

export type RuleMeta = {
  key: RuleKey;
  label: string;
  /** La regla en una frase: «Si pasa esto, crear esta tarea». */
  sentence: string;
  /** Cómo se ve una tarea creada por la regla. */
  example: string;
  /** Qué crea y cuándo se cierra sola, con detalle. */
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
    sentence: "Si alguien reserva por internet, crear una tarea para llamar y confirmar.",
    example: "Llamar para confirmar · Ana P. (mañana 10:00)",
    description: "Cuando alguien reserva desde la web, se crea \"Llamar para confirmar\". Se cierra sola al confirmar o cancelar la cita.",
    audience: "Recepción (quien agenda y no es profesional)",
    defaultEnabled: true,
    type: "CALL",
    requiredPermission: "RECEPCION",
  },
  {
    key: "CITA_MANANA",
    label: "Citas de mañana sin confirmar",
    sentence: "Cada día, crear una lista con las citas de mañana que falta confirmar.",
    example: "Confirmar citas de mañana · 0/8",
    description: "Cada día, una lista con las citas de mañana por confirmar. Cada cita se marca sola al confirmarla.",
    audience: "Recepción (quien agenda y no es profesional)",
    defaultEnabled: true,
    type: "CONFIRM",
    requiredPermission: "RECEPCION",
  },
  {
    key: "PAGO_VENCIDO",
    label: "Pago vencido",
    sentence: "Si un pago lleva 7 días pendiente o una cita quedó sin cobrar, crear una tarea para cobrarlo.",
    example: "Cobrar · Juan S. ($35.000)",
    description: "Pagos pendientes de hace más de 7 días y citas atendidas de días anteriores sin cobrar. Se cierra sola al cobrar.",
    audience: "Quien maneja la caja",
    defaultEnabled: true,
    type: "CHARGE",
    requiredPermission: "CAJA",
  },
  {
    key: "LEAD_CALIENTE",
    label: "Interesado caliente",
    sentence: "Si alguien muy interesado lleva 24 horas sin respuesta, crear una tarea para responderle hoy.",
    example: "Responder hoy · Camila R.",
    description: "Interesados urgentes o marcados como calientes sin respuesta en 24 horas: \"Responder hoy\". Se cierra sola al responderle.",
    audience: "Quien atiende Interesados",
    defaultEnabled: true,
    type: "MESSAGE",
    requiredPermission: "LEADS",
  },
  {
    key: "FICHA_SIN_CERRAR",
    label: "Ficha sin cerrar",
    sentence: "Si una atención de un día anterior quedó abierta, crear una tarea para cerrar la ficha.",
    example: "Cerrar la ficha · Pedro M. (ayer)",
    description: "Atenciones de días anteriores que el profesional no cerró. Solo la ve ese profesional (y el administrador). Se cierra sola al cerrar la ficha.",
    audience: "El profesional que atendió",
    defaultEnabled: true,
    type: "RECORD",
    requiredPermission: "CLINICAL_VISITS",
  },
  {
    key: "CONSENTIMIENTO_SIN_FIRMAR",
    label: "Consentimiento sin firmar",
    sentence: "Si un consentimiento quedó sin firma, crear una tarea para pedirla.",
    example: "Falta la firma · Rosa T.",
    description: "Consentimientos guardados con la firma vacía. Se cierra sola cuando se firma.",
    audience: "El profesional que lo creó",
    defaultEnabled: true,
    type: "SIGNATURE",
    requiredPermission: "CLINICAL_VISITS",
  },
  {
    key: "VACACIONES",
    label: "Solicitud de vacaciones",
    sentence: "Si alguien del equipo pide vacaciones, crear una tarea para responderle.",
    example: "Responder solicitud de vacaciones · Marta",
    description: "Cada solicitud pendiente se vuelve \"Responder solicitud\". Se cierra sola al aprobarla o rechazarla.",
    audience: "Quien administra el equipo",
    defaultEnabled: true,
    type: "APPROVAL",
    requiredPermission: "USERS",
  },
  {
    key: "LIQUIDACION_LISTA",
    label: "Liquidación lista",
    sentence: "Al empezar el mes, crear una tarea para cerrar las liquidaciones del mes pasado.",
    example: "Cerrar la liquidación de noviembre",
    description: "Al empezar el mes, \"Cerrar la liquidación del mes pasado\" si hubo atenciones. Se cierra sola al cerrar el mes y avisar.",
    audience: "Quien tiene Liquidaciones",
    defaultEnabled: true,
    type: "APPROVAL",
    requiredPermission: "LIQUIDACIONES",
  },
  {
    key: "ENCUESTA_BAJA",
    label: "Paciente insatisfecho",
    sentence: "Si un paciente pone nota 1 o 2 en la encuesta, crear una tarea para llamarlo.",
    example: "Llamar a paciente insatisfecho · Luis G.",
    description: "Cuando un paciente pone nota 1 o 2 en la encuesta de satisfacción, \"Llamar a paciente insatisfecho\". Se cierra sola a los 14 días.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "CALL",
    requiredPermission: "ADMIN",
  },
  {
    key: "CONTROL_VENCIDO",
    label: "Control vencido",
    sentence: "Si a un paciente se le pasó el control y no tiene hora, crear una tarea para llamarlo.",
    example: "Llamar para control · Elena V.",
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
    sentence: "Una semana antes de la mantención de una máquina, crear una tarea para programarla.",
    example: "Programar mantención · Sillón dental",
    description:
      "Equipos y salas con «Mantención cada N días»: una semana antes de la fecha, \"Programar mantención\". Se cierra sola al registrar la mantención.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "ADMIN",
  },
  {
    key: "STOCK_BAJO",
    label: "Insumos que se acaban",
    sentence: "Si un insumo alcanza para una semana o menos, o alguien avisa que se acaba, crear una tarea para pedirlo.",
    example: "Pedir guantes talla M (queda para unos 6 días)",
    description:
      "Insumos del Inventario que alcanzan para 7 días o menos, que llegaron a su mínimo o que alguien marcó con «Se está acabando». Se cierra sola al recibir el pedido. Si en 3 días nadie la resuelve, avisa también a Administración.",
    audience: "La persona encargada del inventario (si no hay, Administración)",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "INVENTARIO",
  },
  {
    key: "CONTEO_INSUMOS",
    label: "Conteo del mes",
    sentence: "Una vez al mes, crear una tarea para contar los insumos del día a día.",
    example: "Contar los insumos de enero",
    description:
      "Con el conteo, Zensya sabe cuánto se gasta, para cuántos días alcanza y qué pedir. El día del mes se elige en Inventario › Ajustes. Se cierra sola al terminar de contar.",
    audience: "La persona encargada del inventario (si no hay, Administración)",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "INVENTARIO",
  },
  {
    key: "INSUMO_POR_VENCER",
    label: "Insumo por vencer",
    sentence: "Si un producto vence en 30 días o menos, crear una tarea para usarlo primero.",
    example: "Usar primero · Ácido hialurónico (vence 14 ene)",
    description:
      "Lotes del Inventario que vencen en 30 días o menos, o ya vencidos: \"Usar primero\" o \"Dar de baja\". Se cierra sola cuando el lote queda en 0.",
    audience: "El administrador",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "ADMIN",
  },
  {
    key: "PUBLICAR_REDES",
    label: "Publicación para hoy",
    sentence: "El día de una publicación de redes, crear una tarea para subirla.",
    example: "Publicar en Instagram · Tres ejercicios para la espalda",
    description:
      "Publicaciones de CRM › Campañas › Redes sociales con fecha para hoy o atrasadas hasta dos semanas. Se cierra sola con «Ya la publiqué», o si se cambia de día.",
    audience: "Quien preparó la publicación (si ya no está, Administración)",
    defaultEnabled: true,
    type: "OTHER",
    requiredPermission: "LEADS",
  },
  {
    key: "DESEMPENO_BAJA",
    label: "Indicador en baja",
    sentence: "Si bajan los ingresos, las atenciones o la ocupación, crear una tarea para revisarlo.",
    example: "Revisar en Reportes · menos atenciones que el mes pasado",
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

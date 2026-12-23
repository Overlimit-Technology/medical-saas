/**
 * Configuración: el único mapa de ajustes de Zensya (clínica y CRM juntos).
 * Regla: cada ajuste vive en un solo lugar y se abre en 2 clics (Configuración → el ajuste).
 * Sin íconos ni React, para usarlo también en el servidor y en las pruebas.
 */
export const SETTING_GROUPS = ["Mi clínica", "Agenda y reservas", "Atención y servicios", "Mensajes y avisos", "Ventas e interesados", "Cobros y plan", "Equipo y seguridad"] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];

export type SettingDef = {
  id: string;
  group: SettingGroup;
  title: string;
  /** Una frase: qué cambia si lo tocas. Sin palabras técnicas. */
  description: string;
  href: string;
  /** Nombre del ícono de lucide-react. */
  icon: string;
  /** Sinónimos para el buscador (incluye los nombres antiguos). */
  keywords: string;
};

const own = (slug: string) => `/configuracion/${slug}`;

export const SETTINGS: SettingDef[] = [
  { id: "clinic", group: "Mi clínica", title: "Nombre, logo y colores", description: "Cómo se ve tu clínica, sus datos y sus redes sociales.", href: own("personalizacion"), icon: "Palette", keywords: "logo color marca personalizacion personalizar direccion telefono sitio web sede instagram facebook tiktok redes sociales rut" },
  { id: "boxes", group: "Mi clínica", title: "Boxes y salas", description: "Los lugares donde atiendes.", href: own("boxes"), icon: "DoorOpen", keywords: "sala box consulta mapa" },
  { id: "holidays", group: "Mi clínica", title: "Feriados y cierres", description: "Los días en que no se puede agendar.", href: own("feriados"), icon: "CalendarOff", keywords: "feriado cierre cerrado festivo dia libre region" },
  { id: "reception-panel", group: "Mi clínica", title: "Pantalla de recepción", description: "Lo primero que ve recepción al entrar.", href: own("panel-recepcion"), icon: "LayoutGrid", keywords: "panel inicio widgets recepcion secretaria predeterminado" },

  { id: "booking", group: "Agenda y reservas", title: "Reserva por internet", description: "Un enlace para que los pacientes tomen hora solos.", href: own("reserva"), icon: "CalendarDays", keywords: "link reserva online agendamiento web enlace" },
  { id: "overbooking", group: "Agenda y reservas", title: "Sobrecupos", description: "Cuántas citas extra se pueden agendar en una hora ocupada.", href: own("sobrecupos"), icon: "CalendarPlus", keywords: "sobrecupo agenda extra cupo tope limite" },
  { id: "portal", group: "Agenda y reservas", title: "Portal del paciente", description: "Donde cada paciente ve sus citas y documentos.", href: own("portal"), icon: "HeartPulse", keywords: "portal pacientes enlace cuenta" },

  { id: "treatments", group: "Atención y servicios", title: "Tratamientos y precios", description: "Lo que ofreces y cuánto cuesta.", href: own("tratamientos"), icon: "Pill", keywords: "servicios precios fonasa prestaciones arancel catalogo" },
  { id: "agreements", group: "Atención y servicios", title: "Convenios", description: "Isapres y empresas, con cuánto paga cada una.", href: own("convenios"), icon: "Handshake", keywords: "convenio isapre empresa seguro cobertura copago tarifa" },
  { id: "forms", group: "Atención y servicios", title: "Fichas clínicas", description: "Las preguntas que llena cada especialidad.", href: "/plantillas", icon: "FileText", keywords: "plantillas formulario anamnesis ficha" },
  { id: "incidents", group: "Atención y servicios", title: "Registro de incidentes", description: "Anotar cuando algo sale mal con un paciente, para que no se repita.", href: own("incidentes"), icon: "ShieldAlert", keywords: "eventos adversos acreditacion caida quemadura error remedio reclamo centinela" },
  { id: "clinical-ai", group: "Atención y servicios", title: "IA en la ficha", description: "Dictar en vez de escribir y recibir una nota sugerida.", href: own("ia-ficha"), icon: "Sparkles", keywords: "inteligencia artificial dictado transcripcion nota asistente" },

  { id: "connections", group: "Mensajes y avisos", title: "Conectar WhatsApp e Instagram", description: "Las cuentas por donde te escriben los pacientes.", href: own("conexiones"), icon: "Plug", keywords: "meta facebook messenger whatsapp instagram canales numeros conectar integracion integraciones google" },
  { id: "emails", group: "Mensajes y avisos", title: "Correos automáticos", description: "Confirmaciones, recordatorios y bienvenidas que salen solos.", href: own("avisos"), icon: "Mail", keywords: "correo email recordatorio confirmacion plantilla aviso avisos automaticos" },
  { id: "messaging", group: "Mensajes y avisos", title: "Avisos por WhatsApp", description: "Qué avisos salen por WhatsApp, y un envío de prueba.", href: own("avisos-whatsapp"), icon: "MessageCircle", keywords: "whatsapp plantillas recordatorio mensajeria calidad prueba" },
  { id: "replies", group: "Mensajes y avisos", title: "Respuestas guardadas", description: "Textos listos para usar y respuestas que salen solas.", href: own("respuestas"), icon: "MessageSquareText", keywords: "respuestas rapidas automaticas palabra clave fuera de horario comentarios instagram plantillas" },
  { id: "email-designs", group: "Mensajes y avisos", title: "Diseños de correo", description: "Los diseños que reutilizas en tus campañas.", href: "/crm/campanas?tab=plantillas", icon: "LayoutTemplate", keywords: "plantillas correo diseño campaña newsletter" },
  { id: "mass", group: "Mensajes y avisos", title: "Envíos a muchos pacientes", description: "Promociones y eventos por correo.", href: own("envios-masivos"), icon: "Megaphone", keywords: "masivo masivos correo promociones eventos difusion marketing campaña" },
  { id: "contact-consent", group: "Mensajes y avisos", title: "Permiso para escribirle al paciente", description: "El texto que acepta para recibir tus mensajes.", href: own("permiso-mensajes"), icon: "ShieldCheck", keywords: "consentimiento publicidad comunicaciones autorizacion ley" },
  { id: "quiet-hours", group: "Mensajes y avisos", title: "Horario sin mensajes", description: "A qué horas no salen los correos automáticos del CRM.", href: own("horario-sin-mensajes"), icon: "Moon", keywords: "silencio horas noche asignacion avisos" },
  { id: "assistant", group: "Mensajes y avisos", title: "Asistente que sugiere respuestas", description: "Lo que la IA sabe de tu clínica para ayudar a responder.", href: own("asistente"), icon: "Bot", keywords: "ia inteligencia artificial asistente chat sitio web bot" },

  { id: "stages", group: "Ventas e interesados", title: "Etapas de venta", description: "Los pasos desde que preguntan hasta que son pacientes.", href: own("etapas"), icon: "GitBranch", keywords: "pipeline embudo etapas columnas kanban leads crm" },
  { id: "contact-fields", group: "Ventas e interesados", title: "Datos propios y etiquetas", description: "Qué más quieres anotar de cada contacto.", href: own("datos-contacto"), icon: "Tags", keywords: "campos personalizados etiquetas tags prevision comuna crm" },
  { id: "ad-forms", group: "Ventas e interesados", title: "Formularios de anuncios", description: "Dónde llega quien llena un anuncio de Facebook o Instagram.", href: own("formularios-anuncios"), icon: "ClipboardList", keywords: "lead ads leads meta anuncios formulario responsable" },

  { id: "payments", group: "Cobros y plan", title: "Pagos por internet", description: "Cobra con tarjeta por internet o con una máquina.", href: own("pagos"), icon: "CreditCard", keywords: "mercado pago klap point webpay cobrar tarjeta abono devolucion" },
  { id: "plan", group: "Cobros y plan", title: "Mi plan de Zensya", description: "Tu plan, lo que incluye y cuánto pagas.", href: own("plan"), icon: "Receipt", keywords: "suscripcion pago factura facturacion cobro precio prueba" },

  { id: "users", group: "Equipo y seguridad", title: "Personas y permisos", description: "Quién entra a Zensya y qué puede ver.", href: "/equipo", icon: "UserCog", keywords: "usuarios doctores equipo roles permisos invitar" },
  { id: "profiles", group: "Equipo y seguridad", title: "Cargos", description: "Permisos y menú de cada cargo, listos para asignar.", href: "/equipo/perfiles", icon: "IdCard", keywords: "perfil perfiles cargo rol permisos menu acceso" },
  { id: "shared-computer", group: "Equipo y seguridad", title: "Computador compartido y PIN", description: "Varias personas en un mismo computador, cada una con su PIN.", href: own("computador-compartido"), icon: "MonitorSmartphone", keywords: "sesiones pin bloqueo compartido seguridad" },
  { id: "two-factor", group: "Equipo y seguridad", title: "Verificación en dos pasos", description: "Pide un código además de la contraseña.", href: own("dos-pasos"), icon: "LockKeyhole", keywords: "2fa segundo factor codigo contraseña seguridad acceso" },
  { id: "history", group: "Equipo y seguridad", title: "Historial de actividades", description: "Quién hizo qué, y cuándo.", href: own("historial"), icon: "History", keywords: "auditoria registro log accesos exportar csv" },
  { id: "api", group: "Equipo y seguridad", title: "Conectar otros programas", description: "Llaves para que otro sistema lea tus datos.", href: own("api"), icon: "KeyRound", keywords: "api llave token integracion webhook webhooks desarrolladores zapier make" },
];

/** No son ajustes (viven en el menú o en Mi cuenta), pero quien los busque aquí los encuentra. */
export type ElsewhereDef = Omit<SettingDef, "group"> & { where: string };
export const ELSEWHERE: ElsewhereDef[] = [
  { id: "resources", where: "Menú · Gestión", title: "Equipos y mantención", description: "Máquinas, salas y cuándo les toca revisión.", href: own("recursos"), icon: "Wrench", keywords: "maquina maquinas equipo laser mantencion recurso reservar salas" },
  { id: "auto-tasks", where: "Tareas", title: "Tareas que se crean solas", description: "Qué pendientes anota Zensya por ti: cobrar, confirmar, reponer.", href: "/tareas/automatizaciones", icon: "Zap", keywords: "automatica automatizacion regla recordatorio pendiente" },
  { id: "team-vacations", where: "Equipo", title: "Vacaciones del equipo", description: "Solicitudes por aprobar y días de cada persona.", href: "/vacaciones", icon: "CalendarDays", keywords: "ausencias aprobar dias" },
  { id: "payouts", where: "Menú · Gestión", title: "Liquidaciones", description: "El pago del mes a cada profesional.", href: "/liquidaciones", icon: "Wallet", keywords: "honorarios boletas sii sueldo" },
  { id: "me", where: "Mi cuenta", title: "Mis datos y foto", description: "Tu nombre, correo, teléfono y contraseña.", href: "/mi-cuenta", icon: "UserCircle", keywords: "perfil foto contraseña clave cuenta" },
  { id: "my-vacations", where: "Mi cuenta", title: "Mis vacaciones", description: "Pide días y mira cuántos te quedan.", href: "/mi-cuenta?tab=vacaciones", icon: "CalendarDays", keywords: "dias libres ausencia permiso" },
  { id: "private-mode", where: "Mi cuenta", title: "Modo privado", description: "Difumina datos de pacientes al compartir pantalla.", href: "/mi-cuenta?tab=pantalla", icon: "EyeOff", keywords: "difuminar ocultar compartir pantalla privacidad" },
  { id: "team-notifications", where: "Campana", title: "Mis avisos", description: "Los avisos que te llegan a ti.", href: "/notificaciones", icon: "Bell", keywords: "alertas campana notificaciones" },
];

/** Ajustes que se dibujan en `/configuracion/[ajuste]` (los demás ya tienen su propia pantalla). */
export const PANEL_SLUGS = ["reserva", "sobrecupos", "ia-ficha", "conexiones", "avisos", "avisos-whatsapp", "respuestas", "envios-masivos", "permiso-mensajes", "horario-sin-mensajes", "asistente", "etapas", "datos-contacto", "formularios-anuncios", "computador-compartido", "dos-pasos", "incidentes"] as const;
export type PanelSlug = (typeof PANEL_SLUGS)[number];

export const isPanelSlug = (v: string): v is PanelSlug => (PANEL_SLUGS as readonly string[]).includes(v);
export const settingForSlug = (slug: PanelSlug) => SETTINGS.find((s) => s.href === own(slug))!;

/** Direcciones antiguas de la Configuración de la clínica (`?vista=`, `?tab=`, `?ambito=`). null = es la portada. */
export function legacySettingHref(q: { vista?: string; tab?: string; ambito?: string }): string | null {
  if (q.vista === "ia") return own("ia-ficha");
  if (q.vista === "agenda") return own("sobrecupos");
  if (q.vista === "seguridad") return own("computador-compartido");
  if (q.vista === "comunicaciones") {
    const byTab: Record<string, string> = { mensajeria: "avisos-whatsapp", consentimiento: "permiso-mensajes", crm: "conexiones", reserva: "reserva", masivos: "envios-masivos" };
    return own(byTab[q.tab ?? ""] ?? "avisos");
  }
  if (q.tab === "vacaciones") return "/mi-cuenta?tab=vacaciones";
  if (q.ambito) return "/configuracion";
  return null;
}

/** Secciones antiguas de «Ajustes del CRM» y su lugar en la Configuración única. */
export const LEGACY_CRM_SECTIONS: Record<string, string> = {
  integraciones: own("conexiones"),
  canales: own("conexiones"),
  anuncios: "/crm/campanas?tab=todas",
  etapas: own("etapas"),
  campos: own("datos-contacto"),
  plantillas: own("respuestas"),
  ia: own("asistente"),
  asignacion: own("horario-sin-mensajes"),
  general: "/mi-cuenta?tab=pantalla",
  respuestas: own("respuestas"),
  "lead-ads": own("formularios-anuncios"),
};

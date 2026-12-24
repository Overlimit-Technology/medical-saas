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
  { id: "hours", group: "Mi clínica", title: "Días y horario", description: "Qué días atiendes, a qué hora, y los días que cierras.", href: own("horario"), icon: "CalendarClock", keywords: "horario hora apertura cierre abrir cerrar atencion dias semana sabado domingo feriado feriados festivo vacaciones clinica cerrado region" },
  { id: "boxes", group: "Mi clínica", title: "Boxes y salas", description: "Los lugares donde atiendes.", href: own("boxes"), icon: "DoorOpen", keywords: "sala box consulta mapa" },
  { id: "reception-panel", group: "Mi clínica", title: "Pantalla de recepción", description: "Lo primero que ve recepción al entrar.", href: own("panel-recepcion"), icon: "LayoutGrid", keywords: "panel inicio widgets recepcion secretaria predeterminado" },

  { id: "booking", group: "Agenda y reservas", title: "Reserva por internet", description: "Un enlace para que los pacientes tomen hora solos.", href: own("reserva"), icon: "CalendarDays", keywords: "link reserva online agendamiento web enlace" },
  { id: "changes", group: "Agenda y reservas", title: "Cancelaciones y sobrecupos", description: "Hasta cuándo pueden cambiar su hora, y cuántas citas extra caben.", href: own("cancelaciones"), icon: "CalendarPlus", keywords: "sobrecupo agenda extra cupo tope limite cancelar anular reagendar cambiar plazo horas antes" },
  { id: "portal", group: "Agenda y reservas", title: "Portal del paciente", description: "Donde cada paciente ve sus citas y documentos.", href: own("portal"), icon: "HeartPulse", keywords: "portal pacientes enlace cuenta" },

  { id: "treatments", group: "Atención y servicios", title: "Tratamientos y precios", description: "Lo que ofreces y cuánto cuesta.", href: own("tratamientos"), icon: "Pill", keywords: "servicios precios fonasa prestaciones arancel catalogo" },
  { id: "agreements", group: "Atención y servicios", title: "Convenios con isapres y empresas", description: "Cuánto paga cada una y cuánto paga el paciente.", href: own("convenios"), icon: "Handshake", keywords: "convenio isapre empresa seguro cobertura copago tarifa" },
  { id: "forms", group: "Atención y servicios", title: "Fichas y documentos", description: "Lo que se pregunta al atender y las recetas, órdenes y consentimientos que entregas.", href: "/plantillas", icon: "FileText", keywords: "plantillas formulario anamnesis ficha clinica receta orden examen consentimiento presupuesto informe certificado" },
  { id: "incidents", group: "Atención y servicios", title: "Registro de incidentes", description: "Anotar cuando algo sale mal con un paciente, para que no se repita.", href: own("incidentes"), icon: "ShieldAlert", keywords: "eventos adversos acreditacion caida quemadura error remedio reclamo centinela" },
  { id: "clinical-ai", group: "Atención y servicios", title: "IA en la ficha", description: "Dictar en vez de escribir y recibir una nota sugerida.", href: own("ia-ficha"), icon: "Sparkles", keywords: "inteligencia artificial dictado transcripcion nota asistente" },

  { id: "connections", group: "Mensajes y avisos", title: "Conectar WhatsApp e Instagram", description: "Las cuentas por donde te escriben los pacientes.", href: own("conexiones"), icon: "Plug", keywords: "meta facebook messenger whatsapp instagram canales numeros conectar integracion integraciones google" },
  { id: "notices", group: "Mensajes y avisos", title: "Avisos automáticos", description: "Recordatorios y confirmaciones que salen solos, por WhatsApp o correo.", href: own("avisos"), icon: "Bell", keywords: "correo email whatsapp recordatorio confirmacion plantilla aviso bienvenida encuesta satisfaccion silencio noche horario sin mensajes prueba mensajeria" },
  { id: "replies", group: "Mensajes y avisos", title: "Respuestas guardadas", description: "Textos listos para usar y respuestas que salen solas.", href: own("respuestas"), icon: "MessageSquareText", keywords: "respuestas rapidas automaticas palabra clave fuera de horario comentarios instagram plantillas" },
  { id: "promotions", group: "Mensajes y avisos", title: "Promociones y permiso", description: "Correos a muchos pacientes, solo a quienes aceptaron recibirlos.", href: own("promociones"), icon: "Megaphone", keywords: "masivo masivos envios correo promociones eventos difusion marketing campaña consentimiento publicidad comunicaciones autorizacion ley permiso" },
  { id: "assistant", group: "Mensajes y avisos", title: "Asistente que sugiere respuestas", description: "Lo que la IA sabe de tu clínica para ayudar a responder.", href: own("asistente"), icon: "Bot", keywords: "ia inteligencia artificial asistente chat sitio web bot" },

  { id: "stages", group: "Ventas e interesados", title: "Etapas de venta", description: "Los pasos desde que preguntan hasta que son pacientes.", href: own("etapas"), icon: "GitBranch", keywords: "pipeline embudo etapas columnas kanban leads crm" },
  { id: "contact-fields", group: "Ventas e interesados", title: "Datos y etiquetas de contactos", description: "Qué más quieres anotar de cada contacto.", href: own("datos-contacto"), icon: "Tags", keywords: "campos personalizados etiquetas tags prevision comuna crm" },
  { id: "ad-forms", group: "Ventas e interesados", title: "Formularios de anuncios", description: "Dónde llega quien llena un anuncio de Facebook o Instagram.", href: own("formularios-anuncios"), icon: "ClipboardList", keywords: "lead ads leads meta anuncios formulario responsable" },

  { id: "payments", group: "Cobros y plan", title: "Pagos por internet", description: "Cobra con tarjeta por internet o con una máquina.", href: own("pagos"), icon: "CreditCard", keywords: "mercado pago klap point webpay cobrar tarjeta abono devolucion" },
  { id: "plan", group: "Cobros y plan", title: "Mi plan de Zensya", description: "Tu plan, lo que incluye y cuánto pagas.", href: own("plan"), icon: "Receipt", keywords: "suscripcion pago factura facturacion cobro precio prueba" },

  { id: "users", group: "Equipo y seguridad", title: "Personas y permisos", description: "Quién entra a Zensya y qué puede ver.", href: "/equipo", icon: "UserCog", keywords: "usuarios doctores equipo roles permisos invitar" },
  { id: "profiles", group: "Equipo y seguridad", title: "Cargos del equipo", description: "Permisos y menú de cada cargo, listos para asignar.", href: "/equipo/perfiles", icon: "IdCard", keywords: "perfil perfiles cargo rol permisos menu acceso" },
  { id: "access", group: "Equipo y seguridad", title: "Seguridad al entrar", description: "Código además de la contraseña, y PIN en computadores compartidos.", href: own("seguridad"), icon: "LockKeyhole", keywords: "2fa segundo factor codigo contraseña verificacion dos pasos sesiones pin bloqueo computador compartido" },
  { id: "history", group: "Equipo y seguridad", title: "Historial de actividades", description: "Quién hizo qué, y cuándo.", href: own("historial"), icon: "History", keywords: "auditoria registro log accesos exportar csv" },
  { id: "api", group: "Equipo y seguridad", title: "Conectar otros programas", description: "Excel, Power BI, Zapier o el programa que uses.", href: own("api"), icon: "KeyRound", keywords: "api llave token integracion webhook webhooks desarrolladores zapier make" },
];

/** No son ajustes (viven en el menú o en Mi cuenta), pero quien los busque aquí los encuentra. */
export type ElsewhereDef = Omit<SettingDef, "group"> & { where: string };
export const ELSEWHERE: ElsewhereDef[] = [
  { id: "resources", where: "Menú · Gestión", title: "Equipos y mantención", description: "Máquinas, salas y cuándo les toca revisión.", href: own("recursos"), icon: "Wrench", keywords: "maquina maquinas equipo laser mantencion recurso reservar salas" },
  { id: "auto-tasks", where: "Tareas", title: "Tareas que se crean solas", description: "Qué pendientes anota Zensya por ti: cobrar, confirmar, reponer.", href: "/tareas/automatizaciones", icon: "Zap", keywords: "automatica automatizacion regla recordatorio pendiente" },
  { id: "team-vacations", where: "Equipo", title: "Vacaciones del equipo", description: "Solicitudes por aprobar y días de cada persona.", href: "/vacaciones", icon: "CalendarDays", keywords: "ausencias aprobar dias" },
  { id: "email-designs", where: "Marketing", title: "Diseños de correo", description: "Los que reutilizas en tus campañas.", href: "/crm/campanas?tab=plantillas", icon: "LayoutTemplate", keywords: "plantillas correo diseño campaña newsletter" },
  { id: "payouts", where: "Menú · Gestión", title: "Liquidaciones", description: "El pago del mes a cada profesional.", href: "/liquidaciones", icon: "Wallet", keywords: "honorarios boletas sii sueldo" },
  { id: "me", where: "Mi cuenta", title: "Mis datos y foto", description: "Tu nombre, correo, teléfono y contraseña.", href: "/mi-cuenta", icon: "UserCircle", keywords: "perfil foto contraseña clave cuenta" },
  { id: "my-vacations", where: "Mi cuenta", title: "Mis vacaciones", description: "Pide días y mira cuántos te quedan.", href: "/mi-cuenta?tab=vacaciones", icon: "CalendarDays", keywords: "dias libres ausencia permiso" },
  { id: "private-mode", where: "Mi cuenta", title: "Modo privado", description: "Difumina datos de pacientes al compartir pantalla.", href: "/mi-cuenta?tab=pantalla", icon: "EyeOff", keywords: "difuminar ocultar compartir pantalla privacidad" },
  { id: "team-notifications", where: "Campana", title: "Mis avisos", description: "Los avisos que te llegan a ti.", href: "/notificaciones", icon: "Bell", keywords: "alertas campana notificaciones" },
];

/** Ajustes que se dibujan en `/configuracion/[ajuste]` (los demás ya tienen su propia pantalla). */
export const PANEL_SLUGS = ["reserva", "cancelaciones", "ia-ficha", "incidentes", "conexiones", "avisos", "respuestas", "promociones", "asistente", "etapas", "datos-contacto", "formularios-anuncios", "seguridad"] as const;
export type PanelSlug = (typeof PANEL_SLUGS)[number];

export const isPanelSlug = (v: string): v is PanelSlug => (PANEL_SLUGS as readonly string[]).includes(v);
export const settingForSlug = (slug: PanelSlug) => SETTINGS.find((s) => s.href === own(slug))!;

/** Páginas que se juntaron con otra: los enlaces guardados siguen llegando. */
export const MOVED_SLUGS: Record<string, string> = {
  sobrecupos: own("cancelaciones"),
  "avisos-whatsapp": own("avisos"),
  "horario-sin-mensajes": `${own("avisos")}#noche`,
  "envios-masivos": own("promociones"),
  "permiso-mensajes": own("promociones"),
  "computador-compartido": own("seguridad"),
  "dos-pasos": own("seguridad"),
};

/** Direcciones antiguas de la Configuración de la clínica (`?vista=`, `?tab=`, `?ambito=`). null = es la portada. */
export function legacySettingHref(q: { vista?: string; tab?: string; ambito?: string }): string | null {
  if (q.vista === "ia") return own("ia-ficha");
  if (q.vista === "agenda") return own("cancelaciones");
  if (q.vista === "seguridad") return own("seguridad");
  if (q.vista === "comunicaciones") {
    const byTab: Record<string, string> = { consentimiento: "promociones", crm: "conexiones", reserva: "reserva", masivos: "promociones" };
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
  asignacion: own("avisos"),
  general: "/mi-cuenta?tab=pantalla",
  respuestas: own("respuestas"),
  "lead-ads": own("formularios-anuncios"),
};

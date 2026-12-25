import { hasPermission } from "@/lib/permissions";
import { PANEL_SLUGS } from "@/lib/settings/catalog";

/**
 * Fuente única de la navegación de Zensya (arquitectura.md, sección 10).
 * De aquí leen la barra lateral, la barra inferior del celular, el buscador Ctrl+K y el middleware.
 * No importa íconos ni React para poder usarse también en el middleware (edge).
 *
 * Las rutas son las actuales; la sesión 4 las cambia a las definitivas en español (arquitectura.md, sección 8)
 * cambiando solo `href` aquí.
 */

export type Role = "ADMIN" | "SECRETARY" | "DOCTOR";

export type AccessContext = {
  role: string | null | undefined;
  permissions: readonly string[];
  isSuperAdmin?: boolean;
  /** Sesión 8: módulos que el perfil oculta del menú aunque tenga el permiso (no da acceso nuevo). */
  hiddenModules?: readonly string[];
  /** La clínica encendió el Registro de incidentes: recién ahí aparece en el menú. */
  incidentsEnabled?: boolean;
  /** La IA está conectada: sin ella el dictado no escribe nada, así que no se ofrece. */
  dictationEnabled?: boolean;
};

export type ModuleKey =
  | "inicio"
  | "agenda"
  | "salaKine"
  | "caja"
  | "pacientes"
  | "atenciones"
  | "dictado"
  | "eventos"
  | "eventosAdversos"
  | "inventario"
  | "equipos"
  | "tareas"
  | "mensajes"
  | "interesados"
  | "chat"
  | "misBoletas"
  | "reportes"
  | "sucursales"
  | "liquidaciones"
  | "equipo"
  | "configuracion"
  // CRM (contactabilidad). El seguimiento de tareas es una pestaña de Interesados (D-153).
  | "crmInicio"
  | "contactos" | "campanas" | "reputacion" | "captacion" | "automatizaciones" | "crmReportes" | "crmAjustes";

/**
 * Espacios de trabajo: "clinica" es la operación diaria; "crm" es la contactabilidad (interesados,
 * conversaciones, contactos y su seguimiento), casi otro software con su propio menú e inicio.
 * Se cambia con el interruptor del encabezado del menú lateral y se deduce de la ruta (/crm...).
 */
export type Workspace = "clinica" | "crm";

/** Contadores que la barra lateral pide a /api/shell/summary. */
export type CounterKey = "agendaUnconfirmed" | "cajaPending" | "openRecords" | "vacationRequests" | "tasksDue" | "eventsUpcoming";

export type NavModule = {
  key: ModuleKey;
  label: string;
  /** Etiqueta para el Profesional cuando cambia ("Mi agenda"). */
  doctorLabel?: string;
  /** Etiqueta corta dentro de su propio menú ("Inicio" en vez de "Inicio del CRM"). */
  shortLabel?: string;
  /** Espacio de trabajo al que pertenece (por omisión, la clínica). */
  workspace?: Workspace;
  href: string;
  /** Otras rutas que marcan este ítem como activo. */
  matchPrefixes?: string[];
  /** Activo solo en su ruta exacta (el inicio del CRM no se marca en sus secciones). */
  exact?: boolean;
  /** Nombre del ícono de lucide-react (se resuelve en la barra lateral). */
  icon: string;
  group: "diario" | "administracion";
  /** Qué hace, en una frase. Lo usa el buscador. */
  description: string;
  counter?: CounterKey;
  counterTone?: "accent" | "danger";
  /** No va en el menú; quien lo necesite lo fija con «Personalizar menú» o lo abre por su enlace. */
  offMenu?: true;
  canAccess: (ctx: AccessContext) => boolean;
};

const isAdmin = (ctx: AccessContext) => ctx.role === "ADMIN" || ctx.isSuperAdmin === true;
const perm = (ctx: AccessContext, p: Parameters<typeof hasPermission>[2]) =>
  hasPermission(ctx.role, ctx.permissions, p, ctx.isSuperAdmin === true);

/**
 * Caja: permiso CAJA (sesión 8). El traspaso se lo dio a toda Secretaria que tenía AGENDA,
 * así nadie perdió acceso. El Administrador la tiene siempre.
 */
export function canUseCaja(ctx: AccessContext) {
  return isAdmin(ctx) || perm(ctx, "CAJA");
}

/**
 * Quién ve datos clínicos de un paciente (fichas, imágenes y observaciones de estudios).
 * Mínimo acceso (Ley 20.584): el Administrador y el Profesional con permiso de atenciones.
 * La secretaria ve datos, citas, tratamientos, pagos y la lista de documentos, sin su contenido clínico.
 */
export function canSeeClinical(ctx: AccessContext) {
  return isAdmin(ctx) || (ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS"));
}

/**
 * El CRM es de quien atiende la contactabilidad: interesados (LEADS) o mensajes de pacientes
 * (CHAT_META). Tener solo Tareas o Pacientes no lo abre: eso se hace desde la Clínica.
 */
export function canOpenCrm(ctx: AccessContext) {
  return perm(ctx, "LEADS") || perm(ctx, "CHAT_META");
}

export const NAV_MODULES: NavModule[] = [
  { key: "inicio", label: "Inicio", href: "/inicio", icon: "Home", group: "diario", description: "Lo que tienes que hacer hoy", canAccess: () => true },
  {
    key: "agenda",
    label: "Agenda",
    doctorLabel: "Mi agenda",
    href: "/agenda",
    matchPrefixes: ["/agenda", "/appointments"],
    icon: "CalendarDays",
    group: "diario",
    description: "Agendar, mover, confirmar y cancelar citas",
    counter: "agendaUnconfirmed",
    canAccess: (ctx) => perm(ctx, "AGENDA"),
  },
  {
    key: "salaKine",
    label: "Sala kine",
    href: "/sala-kine",
    icon: "Dumbbell",
    group: "diario",
    description: "Pacientes y sesiones de kinesiología del día en una sola vista",
    canAccess: (ctx) => perm(ctx, "AGENDA"),
  },
  {
    key: "caja",
    label: "Caja",
    href: "/caja",
    icon: "Wallet",
    group: "diario",
    description: "Cobrar, ver el total del día y cerrar la caja",
    counter: "cajaPending",
    canAccess: canUseCaja,
  },
  {
    key: "pacientes",
    label: "Pacientes",
    href: "/pacientes",
    matchPrefixes: ["/pacientes", "/seguimiento"],
    icon: "Users",
    group: "diario",
    description: "Buscar un paciente y ver su ficha",
    canAccess: (ctx) => perm(ctx, "PATIENTS"),
  },
  {
    key: "atenciones",
    label: "Atenciones",
    href: "/atenciones",
    matchPrefixes: ["/atenciones"],
    icon: "Stethoscope",
    group: "diario",
    description: "Atender al paciente y escribir su ficha",
    counter: "openRecords",
    counterTone: "danger",
    canAccess: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS"),
  },
  {
    key: "dictado",
    label: "Dictado por voz",
    href: "/dictado",
    icon: "Mic",
    group: "diario",
    description: "Dictar la ficha y revisar el borrador antes de guardar",
    canAccess: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS"),
  },
  {
    key: "eventos",
    label: "Eventos",
    href: "/eventos",
    matchPrefixes: ["/eventos"],
    icon: "CalendarHeart",
    group: "diario",
    description: "Terapias grupales, charlas y talleres con link de inscripción",
    // Como el "1 Evento" de Discord: cuántos eventos vienen.
    counter: "eventsUpcoming",
    counterTone: "accent",
    canAccess: () => true,
  },
  {
    key: "eventosAdversos",
    label: "Registro de incidentes",
    href: "/eventos-adversos",
    matchPrefixes: ["/eventos-adversos"],
    icon: "ShieldAlert",
    group: "administracion",
    offMenu: true,
    description: "Anota si un paciente se cae, reacciona mal o hay un error, para que no se repita. Lo piden algunas acreditaciones",
    // Cualquiera del equipo notifica (acreditación); la lista completa es del Administrador.
    canAccess: () => true,
  },
  {
    key: "tareas",
    label: "Tareas",
    href: "/tareas",
    matchPrefixes: ["/tareas"],
    icon: "ListChecks",
    group: "diario",
    description: "Lo pendiente tuyo y del equipo: llamar, cobrar, confirmar, responder",
    counter: "tasksDue",
    counterTone: "danger",
    // Permiso TAREAS (sesión 8; el traspaso se lo dio a todos).
    canAccess: (ctx) => perm(ctx, "TAREAS"),
  },
  {
    key: "chat",
    label: "Chat del equipo",
    href: "/chat",
    icon: "MessagesSquare",
    group: "diario",
    description: "Conversar con los compañeros de la clínica",
    // Antes del rediseño el chat interno se mostraba a todos; se mantiene así para no quitar acceso.
    canAccess: () => true,
  },
  {
    key: "misBoletas",
    label: "Mis boletas",
    href: "/mis-boletas",
    icon: "Receipt",
    group: "diario",
    description: "Tus boletas de honorarios y pagos recibidos",
    canAccess: (ctx) => ctx.role === "DOCTOR",
  },
  {
    key: "reportes",
    label: "Reportes",
    href: "/reportes",
    icon: "BarChart3",
    group: "administracion",
    description: "Ingresos, atenciones, inasistencias y ocupación comparados con el período anterior",
    canAccess: (ctx) => perm(ctx, "REPORTES"),
  },
  {
    key: "inventario",
    label: "Inventario",
    href: "/inventario",
    icon: "Package",
    group: "administracion",
    description: "Stock de insumos por bodega, vencimientos y lo que usa cada tratamiento",
    // F-020: lo administra quien tiene «Inventario»; quien atiende puede descontar los insumos de un tratamiento.
    canAccess: (ctx) => perm(ctx, "INVENTARIO"),
  },
  {
    key: "equipos",
    label: "Equipos y mantención",
    href: "/configuracion/recursos",
    icon: "Wrench",
    group: "administracion",
    description: "Máquinas y salas: ficha, próxima mantención e historial",
    canAccess: (ctx) => perm(ctx, "BOXES"),
  },
  {
    key: "sucursales",
    label: "Sucursales",
    href: "/sucursales",
    icon: "Building2",
    group: "administracion",
    description: "Todas tus sedes juntas: cómo va cada una, quién trabaja dónde y cambiar de sede",
    canAccess: isAdmin,
  },
  {
    key: "liquidaciones",
    label: "Liquidaciones",
    href: "/liquidaciones",
    icon: "Calculator",
    group: "administracion",
    description: "Calcular y aprobar el pago a cada profesional",
    canAccess: (ctx) => perm(ctx, "LIQUIDACIONES"),
  },
  {
    key: "equipo",
    label: "Equipo",
    href: "/equipo",
    matchPrefixes: ["/equipo", "/vacaciones"],
    icon: "UsersRound",
    group: "administracion",
    description: "Personas de la sede, sus accesos y vacaciones",
    counter: "vacationRequests",
    canAccess: (ctx) => perm(ctx, "USERS"),
  },
  {
    key: "configuracion",
    label: "Configuración",
    href: "/configuracion",
    matchPrefixes: ["/configuracion", "/plantillas"],
    icon: "Settings",
    group: "administracion",
    description: "Datos de la sede, boxes, tratamientos, reserva online y correos",
    // También quien puede cambiar algo de la clínica: boxes o tratamientos (coordinación) y las fichas (profesionales).
    canAccess: (ctx) => isAdmin(ctx) || ctx.role === "DOCTOR" || perm(ctx, "BOXES") || perm(ctx, "TREATMENTS"),
  },

  // ─── CRM (contactabilidad): su propio menú, al pasar a "CRM" en el encabezado del menú lateral ───
  {
    key: "crmInicio",
    label: "Inicio del CRM",
    shortLabel: "Inicio",
    workspace: "crm",
    href: "/crm",
    exact: true,
    icon: "Gauge",
    group: "diario",
    description: "Contactabilidad de hoy: interesados, seguimientos, conversaciones y contactos",
    canAccess: canOpenCrm,
  },
  {
    key: "mensajes",
    label: "Conversaciones",
    workspace: "crm",
    href: "/crm/conversaciones",
    matchPrefixes: ["/crm/conversaciones"],
    icon: "MessageSquareText",
    group: "diario",
    description: "Responder WhatsApp, Instagram y Messenger de pacientes e interesados",
    canAccess: (ctx) => perm(ctx, "CHAT_META"),
  },
  {
    key: "interesados",
    label: "Interesados",
    workspace: "crm",
    href: "/crm/interesados",
    // /crm/seguimiento redirige a la pestaña Seguimiento de Interesados.
    matchPrefixes: ["/crm/interesados", "/crm/seguimiento"],
    icon: "UserPlus",
    group: "diario",
    description: "Embudos de personas que preguntaron y todavía no son pacientes, y su seguimiento en tablero",
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "contactos",
    label: "Contactos",
    workspace: "crm",
    href: "/crm/contactos",
    matchPrefixes: ["/crm/contactos"],
    icon: "Contact",
    group: "diario",
    description: "Interesados y pacientes en un solo directorio: listas, etiquetas, consentimiento y duplicados",
    // Los pacientes aparecen solo con el permiso PATIENTS (y nunca con datos clínicos).
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "campanas",
    label: "Campañas",
    workspace: "crm",
    href: "/crm/campanas",
    matchPrefixes: ["/crm/campanas"],
    icon: "CalendarHeart",
    group: "diario",
    description: "Resultados de campañas, eventos y promociones",
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "reputacion",
    label: "Reputación",
    workspace: "crm",
    href: "/crm/reputacion",
    matchPrefixes: ["/crm/reputacion"],
    icon: "Star",
    group: "diario",
    description: "Invitaciones para dejar una reseña pública",
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "crmReportes",
    label: "Reportes",
    workspace: "crm",
    href: "/crm/reportes",
    matchPrefixes: ["/crm/reportes"],
    icon: "BarChart3",
    group: "diario",
    description: "Embudo, audiencia y llamadas",
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "captacion",
    label: "Captación",
    workspace: "crm",
    href: "/crm/captacion",
    matchPrefixes: ["/crm/captacion"],
    icon: "QrCode",
    group: "diario",
    description: "Formularios, enlaces con QR y botón de contacto para el sitio",
    canAccess: (ctx) => perm(ctx, "LEADS"),
  },
  {
    key: "automatizaciones",
    label: "Automatizaciones",
    workspace: "crm",
    href: "/crm/automatizaciones",
    matchPrefixes: ["/crm/automatizaciones"],
    icon: "Workflow",
    group: "diario",
    description: "Flujos que responden solos: tareas, avisos, etapas y correos",
    // Solo administración: los pasos se hacen en nombre de quien activa el flujo.
    canAccess: (ctx) => perm(ctx, "LEADS") && (ctx.role === "ADMIN" || ctx.isSuperAdmin === true),
  },
  {
    key: "crmAjustes",
    label: "Configuración",
    workspace: "crm",
    href: "/crm/ajustes",
    matchPrefixes: ["/crm/ajustes"],
    icon: "Settings",
    group: "diario",
    description: "Todos los ajustes de la clínica y del CRM",
    canAccess: (ctx) => perm(ctx, "LEADS") && (ctx.role === "ADMIN" || ctx.isSuperAdmin === true),
  },
];

/** Módulos que nadie puede ocultar: sin ellos se pierde el inicio o la forma de volver a configurar. */
export const ALWAYS_VISIBLE: ReadonlySet<ModuleKey> = new Set<ModuleKey>(["inicio", "crmInicio", "configuracion", "crmAjustes"]);

/** Accesos de la barra inferior del celular por rol (arquitectura.md, sección 3). */
const MOBILE_TABS: Record<Role, ModuleKey[]> = {
  SECRETARY: ["inicio", "agenda", "caja", "pacientes"],
  DOCTOR: ["inicio", "agenda", "atenciones", "dictado"],
  ADMIN: ["inicio", "agenda", "caja", "tareas"],
};

export function modulesFor(ctx: AccessContext) {
  // El perfil puede ocultar módulos del menú (nunca un Inicio ni Configuración); ocultar no quita el permiso.
  const hidden = ctx.hiddenModules ?? [];
  const visible = NAV_MODULES.filter((m) => (m.key !== "dictado" || ctx.dictationEnabled === true) && (!m.offMenu || (m.key === "eventosAdversos" && ctx.incidentsEnabled === true)) && m.canAccess(ctx) && (ALWAYS_VISIBLE.has(m.key) || !hidden.includes(m.key)));
  // El inicio del CRM aparece solo si queda alguna sección del CRM que mostrar.
  const crmSections = visible.some((m) => m.workspace === "crm" && m.key !== "crmInicio");
  return visible
    .filter((m) => m.key !== "crmInicio" || crmSections)
    .map((m) => ({
      ...m,
      workspace: m.workspace ?? ("clinica" as Workspace),
      label: ctx.role === "DOCTOR" && m.doctorLabel ? m.doctorLabel : m.label,
    }));
}

/** Hasta 4 accesos para el celular: los del rol que la persona puede ver; si faltan, los primeros de su menú. */
export function mobileTabsFor(ctx: AccessContext) {
  const visible = modulesFor(ctx).filter((m) => m.workspace === "clinica");
  const preferred = (MOBILE_TABS[(ctx.role as Role) ?? "SECRETARY"] ?? [])
    .map((k) => visible.find((m) => m.key === k))
    .filter((m): m is (typeof visible)[number] => Boolean(m));
  const rest = visible.filter((m) => !preferred.includes(m));
  return [...preferred, ...rest].slice(0, 4);
}

export function isModuleActive(m: Pick<NavModule, "href" | "matchPrefixes" | "exact">, pathname: string) {
  if (m.exact) return pathname === m.href;
  return (m.matchPrefixes ?? [m.href]).some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Inicio de cada espacio de trabajo. */
export const CRM_HREF = "/crm";
export const WORKSPACE_HOME: Record<Workspace, string> = { clinica: "/inicio", crm: CRM_HREF };

/** El espacio sale de la ruta: todo lo que vive bajo /crm es del CRM. */
export function workspaceForPath(pathname: string): Workspace {
  return pathname === CRM_HREF || pathname.startsWith(`${CRM_HREF}/`) ? "crm" : "clinica";
}

/** Secciones del CRM que la persona ve, en el orden de su menú. */
export function crmSectionsFor(ctx: AccessContext) {
  return modulesFor(ctx).filter((m) => m.workspace === "crm");
}

type RouteRule = { prefix: string; exact?: boolean; check: (ctx: AccessContext) => boolean };

const anyOf = (...ps: Parameters<typeof hasPermission>[2][]) => (ctx: AccessContext) => ps.some((p) => perm(ctx, p));

/**
 * Quién puede abrir cada pantalla (arquitectura.md, sección 7). El middleware aplica esta lista:
 * si una pantalla no está en el menú de la persona, la ruta responde "no tienes acceso".
 * Orden: lo más específico primero. Una ruta sin regla queda abierta para cualquier sesión con sede.
 */
export const ROUTE_RULES: RouteRule[] = [
  { prefix: "/sin-acceso", check: () => true },
  { prefix: "/inicio", check: () => true },
  // CRM: cada sección con su permiso; su inicio, para quien atiende interesados o mensajes.
  { prefix: "/crm/conversaciones", check: (ctx) => perm(ctx, "CHAT_META") },
  { prefix: "/crm/interesados", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm/reputacion", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm/campanas", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm/contactos", check: (ctx) => perm(ctx, "LEADS") },
  // Fase 3: Captación con Interesados; Automatizaciones solo administración (los pasos van a su nombre).
  { prefix: "/crm/captacion", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm/reportes", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm/ajustes", check: (ctx) => perm(ctx, "LEADS") && (ctx.role === "ADMIN" || ctx.isSuperAdmin === true) },
  { prefix: "/crm/automatizaciones", check: (ctx) => perm(ctx, "LEADS") && (ctx.role === "ADMIN" || ctx.isSuperAdmin === true) },
  // Redirige a la pestaña Seguimiento de Interesados (D-153).
  { prefix: "/crm/seguimiento", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/crm", check: canOpenCrm },
  { prefix: "/agenda", check: (ctx) => perm(ctx, "AGENDA") },
  { prefix: "/appointments", check: anyOf("AGENDA", "CLINICAL_VISITS") },
  // GC02: Gastos los registra Administración y los consulta quien tiene Reportes (va antes que /caja).
  { prefix: "/caja/gastos", check: (ctx) => isAdmin(ctx) || perm(ctx, "REPORTES") },
  // OP04: el flujo de caja, igual que Gastos.
  { prefix: "/caja/flujo", check: (ctx) => isAdmin(ctx) || perm(ctx, "REPORTES") },
  { prefix: "/caja", check: canUseCaja },
  // QA sesión 10 (D-124): la ficha de un paciente también la abre quien lo atiende (Ley 20.584);
  // la lista completa sigue pidiendo PATIENTS. La API /api/patients/[id] ya lo permitía.
  { prefix: "/pacientes/", check: (ctx) => perm(ctx, "PATIENTS") || canSeeClinical(ctx) },
  { prefix: "/pacientes", check: (ctx) => perm(ctx, "PATIENTS") },
  { prefix: "/seguimiento", check: (ctx) => perm(ctx, "SEGUIMIENTO") },
  // El profesional asignado aprueba desde su celular aunque no tenga la agenda; el servidor revisa quién puede.
  { prefix: "/sala-kine/reemplazo/", check: () => true },
  { prefix: "/sala-kine", check: (ctx) => perm(ctx, "AGENDA") },
  // La consola de una atención trae datos clínicos: solo quien puede verlos (sesión 6, D-87).
  { prefix: "/atenciones/", check: (ctx) => canSeeClinical(ctx) },
  { prefix: "/atenciones", exact: true, check: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS") },
  { prefix: "/dictado", check: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS") },
  // /mensajes e /interesados redirigen al CRM (next.config.mjs); la regla queda por si se llega directo.
  { prefix: "/mensajes", check: (ctx) => perm(ctx, "CHAT_META") },
  { prefix: "/tareas", check: (ctx) => perm(ctx, "TAREAS") },
  { prefix: "/interesados", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/eventos", check: () => true },
  // GC06: cualquiera notifica; la API limita qué ve cada uno.
  { prefix: "/eventos-adversos", check: () => true },
  { prefix: "/mis-boletas", check: (ctx) => ctx.role === "DOCTOR" },
  { prefix: "/liquidaciones", check: (ctx) => perm(ctx, "LIQUIDACIONES") },
  { prefix: "/reportes", check: (ctx) => perm(ctx, "REPORTES") },
  { prefix: "/inventario", check: (ctx) => perm(ctx, "INVENTARIO") || perm(ctx, "CLINICAL_VISITS") },
  { prefix: "/sucursales", check: isAdmin },
  { prefix: "/equipo/perfiles", check: isAdmin },
  { prefix: "/equipo", check: (ctx) => perm(ctx, "USERS") },
  { prefix: "/vacaciones", check: (ctx) => perm(ctx, "USERS") },
  { prefix: "/configuracion/sede", check: isAdmin },
  { prefix: "/configuracion/boxes", check: (ctx) => perm(ctx, "BOXES") },
  { prefix: "/configuracion/recursos", check: (ctx) => perm(ctx, "BOXES") },
  { prefix: "/configuracion/tratamientos", check: (ctx) => perm(ctx, "TREATMENTS") },
  { prefix: "/configuracion/tareas", check: isAdmin },
  { prefix: "/configuracion/convenios", check: isAdmin },
  { prefix: "/configuracion/panel-recepcion", check: isAdmin },
  { prefix: "/configuracion/api", check: isAdmin },
  { prefix: "/configuracion/personalizacion", check: isAdmin },
  { prefix: "/configuracion/pagos", check: isAdmin },
  { prefix: "/configuracion/plan", check: isAdmin },
  { prefix: "/configuracion/historial", check: isAdmin },
  // Cada ajuste de la sede con pantalla propia: solo administración.
  ...PANEL_SLUGS.map((slug): RouteRule => ({ prefix: `/configuracion/${slug}`, check: isAdmin })),
  { prefix: "/configuracion", check: () => true },
  { prefix: "/plantillas", check: (ctx) => isAdmin(ctx) || ctx.role === "DOCTOR" },
];

/** true/false según ROUTE_RULES; null si la ruta no tiene regla. */
export function canAccessRoute(pathname: string, ctx: AccessContext): boolean | null {
  const rule = ROUTE_RULES.find((r) =>
    r.exact ? pathname === r.prefix || pathname === `${r.prefix}/` : pathname === r.prefix || pathname.startsWith(r.prefix.endsWith("/") ? r.prefix : `${r.prefix}/`),
  );
  return rule ? rule.check(ctx) : null;
}

/** Inicio de cada persona después de entrar o elegir sede. */
export function homePathFor(role: string | null | undefined, isSuperAdmin: boolean) {
  if (role === "ADMIN" && isSuperAdmin) return "/super-admin";
  return "/inicio";
}

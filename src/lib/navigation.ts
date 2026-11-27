import { hasPermission } from "@/lib/permissions";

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
  | "tareas"
  | "mensajes"
  | "interesados"
  | "chat"
  | "misBoletas"
  | "reportes"
  | "liquidaciones"
  | "equipo"
  | "configuracion";

/** Contadores que la barra lateral pide a /api/shell/summary. */
export type CounterKey = "agendaUnconfirmed" | "cajaPending" | "openRecords" | "vacationRequests" | "tasksDue" | "eventsUpcoming";

export type NavModule = {
  key: ModuleKey;
  label: string;
  /** Etiqueta para el Profesional cuando cambia ("Mi agenda"). */
  doctorLabel?: string;
  href: string;
  /** Otras rutas que marcan este ítem como activo. */
  matchPrefixes?: string[];
  /** Nombre del ícono de lucide-react (se resuelve en la barra lateral). */
  icon: string;
  group: "diario" | "administracion";
  /** Qué hace, en una frase. Lo usa el buscador. */
  description: string;
  counter?: CounterKey;
  counterTone?: "accent" | "danger";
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
    key: "mensajes",
    label: "Mensajes",
    href: "/mensajes",
    icon: "MessageSquareText",
    group: "diario",
    description: "Responder WhatsApp, Instagram y Messenger de pacientes",
    canAccess: (ctx) => perm(ctx, "CHAT_META"),
  },
  {
    key: "interesados",
    label: "Interesados",
    href: "/interesados",
    matchPrefixes: ["/interesados"],
    icon: "UserPlus",
    group: "diario",
    description: "Personas que preguntaron y todavía no son pacientes",
    canAccess: (ctx) => perm(ctx, "LEADS"),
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
    // Sesión 9: también quien administra boxes o tratamientos (p. ej. perfil Coordinador clínico).
    canAccess: (ctx) => isAdmin(ctx) || (ctx.role !== "DOCTOR" && (perm(ctx, "BOXES") || perm(ctx, "TREATMENTS"))),
  },
];

/** Accesos de la barra inferior del celular por rol (arquitectura.md, sección 3). */
const MOBILE_TABS: Record<Role, ModuleKey[]> = {
  SECRETARY: ["inicio", "agenda", "caja", "pacientes"],
  DOCTOR: ["inicio", "agenda", "atenciones", "dictado"],
  ADMIN: ["inicio", "agenda", "caja", "tareas"],
};

export function modulesFor(ctx: AccessContext) {
  // El perfil puede ocultar módulos del menú (nunca el Inicio); ocultar no quita el permiso.
  return NAV_MODULES.filter((m) => m.canAccess(ctx) && (m.key === "inicio" || !(ctx.hiddenModules ?? []).includes(m.key))).map((m) => ({
    ...m,
    label: ctx.role === "DOCTOR" && m.doctorLabel ? m.doctorLabel : m.label,
  }));
}

/** Hasta 4 accesos para el celular: los del rol que la persona puede ver; si faltan, los primeros de su menú. */
export function mobileTabsFor(ctx: AccessContext) {
  const visible = modulesFor(ctx);
  const preferred = (MOBILE_TABS[(ctx.role as Role) ?? "SECRETARY"] ?? [])
    .map((k) => visible.find((m) => m.key === k))
    .filter((m): m is (typeof visible)[number] => Boolean(m));
  const rest = visible.filter((m) => !preferred.includes(m));
  return [...preferred, ...rest].slice(0, 4);
}

export function isModuleActive(m: Pick<NavModule, "href" | "matchPrefixes">, pathname: string) {
  return (m.matchPrefixes ?? [m.href]).some((p) => pathname === p || pathname.startsWith(`${p}/`));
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
  { prefix: "/agenda", check: (ctx) => perm(ctx, "AGENDA") },
  { prefix: "/appointments", check: anyOf("AGENDA", "CLINICAL_VISITS") },
  { prefix: "/caja", check: canUseCaja },
  // QA sesión 10 (D-124): la ficha de un paciente también la abre quien lo atiende (Ley 20.584);
  // la lista completa sigue pidiendo PATIENTS. La API /api/patients/[id] ya lo permitía.
  { prefix: "/pacientes/", check: (ctx) => perm(ctx, "PATIENTS") || canSeeClinical(ctx) },
  { prefix: "/pacientes", check: (ctx) => perm(ctx, "PATIENTS") },
  { prefix: "/seguimiento", check: (ctx) => perm(ctx, "SEGUIMIENTO") },
  { prefix: "/sala-kine", check: (ctx) => perm(ctx, "AGENDA") },
  // La consola de una atención trae datos clínicos: solo quien puede verlos (sesión 6, D-87).
  { prefix: "/atenciones/", check: (ctx) => canSeeClinical(ctx) },
  { prefix: "/atenciones", exact: true, check: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS") },
  { prefix: "/dictado", check: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS") },
  { prefix: "/mensajes", check: (ctx) => perm(ctx, "CHAT_META") },
  { prefix: "/tareas", check: (ctx) => perm(ctx, "TAREAS") },
  { prefix: "/interesados", check: (ctx) => perm(ctx, "LEADS") },
  { prefix: "/eventos", check: () => true },
  { prefix: "/mis-boletas", check: (ctx) => ctx.role === "DOCTOR" },
  { prefix: "/liquidaciones", check: (ctx) => perm(ctx, "LIQUIDACIONES") },
  { prefix: "/reportes", check: (ctx) => perm(ctx, "REPORTES") },
  { prefix: "/equipo/perfiles", check: isAdmin },
  { prefix: "/equipo", check: (ctx) => perm(ctx, "USERS") },
  { prefix: "/vacaciones", check: (ctx) => perm(ctx, "USERS") },
  { prefix: "/configuracion/sede", check: isAdmin },
  { prefix: "/configuracion/boxes", check: (ctx) => perm(ctx, "BOXES") },
  { prefix: "/configuracion/tratamientos", check: (ctx) => perm(ctx, "TREATMENTS") },
  { prefix: "/configuracion/tareas", check: isAdmin },
  { prefix: "/configuracion/panel-recepcion", check: isAdmin },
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

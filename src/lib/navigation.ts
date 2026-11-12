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
};

export type ModuleKey =
  | "inicio"
  | "agenda"
  | "caja"
  | "pacientes"
  | "atenciones"
  | "dictado"
  | "mensajes"
  | "interesados"
  | "chat"
  | "misBoletas"
  | "liquidaciones"
  | "equipo"
  | "configuracion";

/** Contadores que la barra lateral pide a /api/shell/summary. */
export type CounterKey = "agendaUnconfirmed" | "cajaPending" | "openRecords" | "vacationRequests";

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
 * Caja: mientras no exista el permiso CAJA (sesión 8), la tiene el Administrador y quien
 * no sea Profesional y tenga AGENDA (hoy la caja vive dentro de la agenda, así nadie pierde acceso).
 * Coincide con la API de caja (api/crm/daily-cash exige SECRETARY o ADMIN).
 */
export function canUseCaja(ctx: AccessContext) {
  if (isAdmin(ctx)) return true;
  return ctx.role === "SECRETARY" && perm(ctx, "AGENDA");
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
    href: "/patients",
    matchPrefixes: ["/patients", "/seguimiento"],
    icon: "Users",
    group: "diario",
    description: "Buscar un paciente y ver su ficha",
    canAccess: (ctx) => perm(ctx, "PATIENTS"),
  },
  {
    key: "atenciones",
    label: "Atenciones",
    href: "/clinical-visits",
    matchPrefixes: ["/clinical-visits", "/consultation"],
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
    href: "/asistente-ia",
    icon: "Mic",
    group: "diario",
    description: "Dictar la ficha y revisar el borrador antes de guardar",
    canAccess: (ctx) => ctx.role === "DOCTOR" && perm(ctx, "CLINICAL_VISITS"),
  },
  {
    key: "mensajes",
    label: "Mensajes",
    href: "/chat-meta",
    icon: "MessageSquareText",
    group: "diario",
    description: "Responder WhatsApp, Instagram y Messenger de pacientes",
    canAccess: (ctx) => perm(ctx, "CHAT_META"),
  },
  {
    key: "interesados",
    label: "Interesados",
    href: "/crm",
    matchPrefixes: ["/crm", "/leads"],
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
    canAccess: (ctx) => perm(ctx, "CHAT"),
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
    key: "liquidaciones",
    label: "Liquidaciones",
    href: "/liquidaciones",
    icon: "Calculator",
    group: "administracion",
    description: "Calcular y aprobar el pago a cada profesional",
    canAccess: isAdmin,
  },
  {
    key: "equipo",
    label: "Equipo",
    href: "/usuarios",
    matchPrefixes: ["/usuarios", "/doctors", "/vacaciones"],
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
    matchPrefixes: ["/configuracion", "/boxes", "/treatments", "/form-templates"],
    icon: "Settings",
    group: "administracion",
    description: "Datos de la sede, boxes, tratamientos, reserva online y correos",
    canAccess: isAdmin,
  },
];

/** Accesos de la barra inferior del celular por rol (arquitectura.md, sección 3). */
const MOBILE_TABS: Record<Role, ModuleKey[]> = {
  SECRETARY: ["inicio", "agenda", "caja", "pacientes"],
  DOCTOR: ["inicio", "agenda", "atenciones", "dictado"],
  ADMIN: ["inicio", "agenda", "caja", "pacientes"],
};

export function modulesFor(ctx: AccessContext) {
  return NAV_MODULES.filter((m) => m.canAccess(ctx)).map((m) => ({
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

/** Inicio de cada persona después de entrar o elegir sede. */
export function homePathFor(role: string | null | undefined, isSuperAdmin: boolean) {
  if (role === "ADMIN" && isSuperAdmin) return "/super-admin";
  return "/inicio";
}

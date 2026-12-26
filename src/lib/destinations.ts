/**
 * Todas las pantallas de Zensya a las que se puede llevar un acceso: el menú, cada ajuste y las pantallas
 * internas (gastos, solicitudes, convenios…), más unas pocas acciones («Agendar una cita»).
 * De aquí eligen «Personalizar menú» y el widget «Acceso directo». Sin íconos ni React: sirve en el servidor.
 */
import { NAV_MODULES, canAccessRoute, type AccessContext, type ModuleKey } from "@/lib/navigation";
import { ELSEWHERE, SETTINGS } from "@/lib/settings/catalog";

export type Destination = {
  href: string;
  label: string;
  description: string;
  /** Nombre del ícono de lucide-react. */
  icon: string;
  /** Título bajo el que aparece en la lista. */
  section: string;
  keywords: string;
  /** Es un ítem del menú (se fija moviéndolo arriba en vez de repetirlo). */
  module?: ModuleKey;
  /** Abre algo listo para llenar en vez de una pantalla. */
  action?: true;
};

type Extra = Omit<Destination, "keywords"> & { keywords?: string; canAccess?: (ctx: AccessContext) => boolean };

const has = (key: ModuleKey) => (ctx: AccessContext) => NAV_MODULES.find((m) => m.key === key)!.canAccess(ctx);

const admin = (ctx: AccessContext) => ctx.role === "ADMIN" || ctx.isSuperAdmin === true;

/** Pantallas propias que no están en el menú ni en Configuración. */
const SCREENS: Extra[] = [
  { href: "/caja/historial", label: "Historial de caja", description: "Un día a la vez: qué entró, qué salió y cómo se cerró.", icon: "History", section: "Caja" },
  { href: "/caja/en-linea", label: "Pagos por internet", description: "Lo que pagaron los pacientes por internet.", icon: "CreditCard", section: "Caja" },
  { href: "/caja/conciliacion", label: "Comparar con el banco", description: "Revisa que lo cobrado llegó a tu cuenta.", icon: "Landmark", section: "Caja", keywords: "conciliacion banco cartola" },
  { href: "/caja/gastos", label: "Gastos", description: "Lo que paga la clínica.", icon: "Receipt", section: "Caja", keywords: "egresos compras arriendo" },
  { href: "/caja/flujo", label: "Entradas y salidas", description: "Lo que se espera cobrar y pagar en las próximas semanas.", icon: "TrendingUp", section: "Caja", keywords: "flujo de caja proyeccion" },
  { href: "/seguimiento", label: "Avance de tratamientos", description: "Cómo va cada paciente con su plan de sesiones.", icon: "Activity", section: "Pacientes", keywords: "seguimiento planes sesiones" },
  { href: "/tareas/solicitudes", label: "Tareas que nos piden", description: "Lo que te pidieron por el enlace público, para aceptar o rechazar.", icon: "Inbox", section: "Tareas", keywords: "solicitudes", canAccess: admin },
  { href: "/tareas/automatizaciones", label: "Tareas que se crean solas", description: "Avisos y tareas automáticas de las citas.", icon: "Zap", section: "Tareas", keywords: "automatizaciones reglas", canAccess: admin },
  { href: "/reportes/convenios", label: "Cobros a convenios", description: "Lo que deben isapres y empresas.", icon: "Handshake", section: "Reportes" },
  { href: "/eventos/paginas", label: "Páginas de eventos", description: "Las páginas públicas que compartes.", icon: "LayoutTemplate", section: "Eventos", canAccess: admin },
];

/** Acciones: la pantalla lee la dirección y abre el formulario. */
const ACTIONS: Extra[] = [
  { href: "/agenda?nuevo=1", label: "Agendar una cita", description: "Abre la agenda con el formulario listo.", icon: "CalendarPlus", section: "Acciones", keywords: "nueva cita hora", action: true, canAccess: (ctx) => ctx.role !== "DOCTOR" || ctx.isSuperAdmin === true },
  { href: "/caja?nuevo=1", label: "Cobrar", description: "Abre la caja con un cobro listo.", icon: "HandCoins", section: "Acciones", keywords: "cobrar venta pago", action: true },
  { href: "/pacientes?nuevo=1", label: "Agregar paciente", description: "Abre la ficha nueva para llenar.", icon: "UserPlus", section: "Acciones", keywords: "nuevo paciente", action: true },
  { href: "/eventos?nuevo=1", label: "Crear un evento", description: "Abre el evento nuevo para llenar.", icon: "CalendarHeart", section: "Acciones", keywords: "nuevo evento taller charla", action: true, canAccess: (ctx) => ctx.role !== "SECRETARY" || ctx.isSuperAdmin === true },
  { href: "/crm/interesados?nuevo=1", label: "Agregar interesado", description: "Anota a alguien que preguntó.", icon: "UserPlus", section: "Acciones", keywords: "nuevo interesado lead", action: true },
];

const pathOf = (href: string) => href.split("?")[0];

function build(): Array<Destination & { canAccess: (ctx: AccessContext) => boolean }> {
  const out = new Map<string, Destination & { canAccess: (ctx: AccessContext) => boolean }>();
  const add = (d: Destination & { canAccess: (ctx: AccessContext) => boolean }) => {
    if (!out.has(d.href)) out.set(d.href, d);
  };
  const byRoute = (href: string) => (ctx: AccessContext) => canAccessRoute(pathOf(href), ctx) !== false;
  for (const a of ACTIONS) add({ keywords: "", ...a, canAccess: (ctx) => byRoute(a.href)(ctx) && (a.canAccess?.(ctx) ?? true) });
  for (const m of NAV_MODULES) {
    // Redirige a Configuración, que ya está en la lista.
    if (m.key === "crmAjustes") continue;
    add({ href: m.href, label: m.label, description: m.description, icon: m.icon, section: m.workspace === "crm" ? "CRM" : "Menú", keywords: "", module: m.key, canAccess: m.canAccess });
  }
  for (const s of SCREENS) add({ keywords: "", ...s, canAccess: (ctx) => byRoute(s.href)(ctx) && (s.canAccess?.(ctx) ?? true) });
  const settings = has("configuracion");
  for (const s of SETTINGS)
    add({ href: s.href, label: s.title, description: s.description, icon: s.icon, section: "Configuración", keywords: s.keywords, canAccess: (ctx) => settings(ctx) && byRoute(s.href)(ctx) });
  for (const s of ELSEWHERE) add({ href: s.href, label: s.title, description: s.description, icon: s.icon, section: "Mi cuenta y equipo", keywords: s.keywords, canAccess: byRoute(s.href) });
  return Array.from(out.values());
}

const ALL = build();
export const DESTINATION_BY_HREF: ReadonlyMap<string, Destination> = new Map(ALL.map((d) => [d.href, d]));

/** Las pantallas y acciones que esta persona puede abrir. */
export const destinationsFor = (ctx: AccessContext): Destination[] => ALL.filter((d) => d.canAccess(ctx));

export function canOpenDestination(href: string, ctx: AccessContext): boolean {
  return ALL.some((d) => d.href === href && d.canAccess(ctx));
}

/** Direcciones que ofrecía el widget «Acceso directo» antes del rediseño. */
const LEGACY: Record<string, string> = {
  "/patients": "/pacientes",
  "/treatments": "/configuracion/tratamientos",
  "/boxes": "/configuracion/boxes",
  "/notifications": "/notificaciones",
  "/portal-paciente": "/configuracion/portal",
  "/clinic-dashboard/clinica": "/configuracion",
};
export const currentHref = (href: string) => LEGACY[href] ?? href;

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function searchDestinations(list: Destination[], query: string): Destination[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((d) => {
    const text = plain(`${d.label} ${d.description} ${d.keywords} ${d.section}`);
    return words.every((w) => text.includes(w));
  });
}

/** Nombre de lucide-react (CalendarDays) al de la biblioteca de íconos del panel (calendar-days). */
export const libraryIcon = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

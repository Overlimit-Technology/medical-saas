/**
 * Menú lateral a gusto: cada persona fija, oculta y ordena. Reglas puras (sin React ni base).
 * · Sin diseño propio se usa el inicial de su cargo; sin cargo, el de Zensya.
 * · Ocultar o fijar nunca cambia permisos: lo que la persona no puede abrir no aparece aunque esté guardado.
 */
import { z } from "zod";
import { DESTINATION_BY_HREF, canOpenDestination } from "@/lib/destinations";
import { ALWAYS_VISIBLE, NAV_MODULES, modulesFor, type AccessContext, type ModuleKey, type Workspace } from "@/lib/navigation";

export type MenuGroup = "dia" | "pacientes" | "gestion" | "crmDia" | "crmPersonas" | "crmMarketing";
export const MENU_GROUPS: MenuGroup[] = ["dia", "pacientes", "gestion", "crmDia", "crmPersonas", "crmMarketing"];

export const GROUP_LABEL: Record<MenuGroup, string> = {
  dia: "Mi día",
  pacientes: "Pacientes",
  gestion: "Gestión",
  crmDia: "Hoy",
  crmPersonas: "Personas",
  crmMarketing: "Marketing",
};

export const GROUP_OF: Record<ModuleKey, MenuGroup> = {
  inicio: "dia",
  agenda: "dia",
  salaKine: "dia",
  caja: "dia",
  tareas: "dia",
  chat: "dia",
  pacientes: "pacientes",
  atenciones: "pacientes",
  dictado: "pacientes",
  eventos: "pacientes",
  eventosAdversos: "gestion",
  misBoletas: "gestion",
  reportes: "gestion",
  inventario: "gestion",
  equipos: "gestion",
  sucursales: "gestion",
  liquidaciones: "gestion",
  equipo: "gestion",
  configuracion: "gestion",
  crmInicio: "crmDia",
  mensajes: "crmDia",
  interesados: "crmPersonas",
  contactos: "crmPersonas",
  campanas: "crmMarketing",
  reputacion: "crmMarketing",
  captacion: "crmMarketing",
  automatizaciones: "crmMarketing",
  crmReportes: "crmDia",
  crmAjustes: "crmMarketing",
};

export const MAX_PINNED = 12;

/** Configuración va fija al pie del menú, en Clínica y en CRM: siempre a la vista y una sola vez. */
export const SETTINGS_HREF = "/configuracion";
const isSettings = (key: ModuleKey) => key === "configuracion" || key === "crmAjustes";

export type MenuLayout = {
  version: 1;
  /** Direcciones fijadas arriba, en orden (pantallas del menú o cualquier otra). */
  pinned: string[];
  /** Ítems del menú que no se muestran. */
  hidden: ModuleKey[];
  /** Orden de los ítems dentro de su grupo. Vacío = el de Zensya. */
  order: ModuleKey[];
};

export const EMPTY_MENU: MenuLayout = { version: 1, pinned: [], hidden: [], order: [] };

const KEYS = new Set<string>(NAV_MODULES.map((m) => m.key));
const isKey = (k: string): k is ModuleKey => KEYS.has(k);
const uniq = <T,>(list: T[]) => Array.from(new Set(list));

export const menuSchema = z.object({
  version: z.literal(1),
  pinned: z.array(z.string().max(120)).max(60),
  hidden: z.array(z.string().max(40)).max(60),
  order: z.array(z.string().max(40)).max(60),
});

/** Lee un menú guardado: descarta lo que ya no existe. null si no hay nada que leer. */
export function readMenu(raw: unknown): MenuLayout | null {
  const parsed = menuSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { pinned, hidden, order } = parsed.data;
  return {
    version: 1,
    pinned: uniq(pinned.filter((h) => DESTINATION_BY_HREF.has(h) && h !== SETTINGS_HREF)).slice(0, MAX_PINNED),
    hidden: uniq(hidden.filter(isKey)).filter((k) => !ALWAYS_VISIBLE.has(k)),
    order: uniq(order.filter(isKey)),
  };
}

/** El menú inicial de un cargo: lo oculto vive en su propia columna desde antes. */
export function profileMenu(profile: { hiddenModules: readonly string[]; menuLayout?: unknown } | null | undefined): MenuLayout {
  if (!profile) return EMPTY_MENU;
  const saved = readMenu(profile.menuLayout) ?? EMPTY_MENU;
  return { ...saved, hidden: profile.hiddenModules.filter(isKey).filter((k) => !ALWAYS_VISIBLE.has(k)) };
}

type Module = ReturnType<typeof modulesFor>[number];

/** Aplica un orden guardado. Un ítem nuevo (que el orden no conoce) entra después de su vecino de siempre. */
export function applyOrder<T extends { key: ModuleKey }>(items: T[], order: readonly ModuleKey[]): T[] {
  if (!order.length) return items;
  const byKey = new Map(items.map((i) => [i.key, i]));
  const out = order.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
  const placed = new Set(out.map((i) => i.key));
  items.forEach((item, i) => {
    if (placed.has(item.key)) return;
    const prev = i > 0 ? out.findIndex((x) => x.key === items[i - 1].key) : -1;
    out.splice(prev + 1, 0, item);
    placed.add(item.key);
  });
  return out;
}

export type MenuEntry = { href: string; label: string; icon: string; module: Module | null };
export type MenuSection = { group: MenuGroup; workspace: Workspace; items: Module[] };
export type MenuView = { pinned: MenuEntry[]; sections: MenuSection[]; hidden: Module[]; settings: Module | null };

/** El menú tal como se dibuja: fijados, grupos en orden y lo oculto (para poder volver a mostrarlo). */
export function buildMenu(ctx: AccessContext, layout: MenuLayout): MenuView {
  // Lo oculto lo decide `layout` (propio o del cargo), no el cargo por separado.
  const all = modulesFor({ ...ctx, hiddenModules: [] });
  const byHref = new Map(all.map((m) => [m.href, m]));
  const pinned = layout.pinned
    .filter((href) => canOpenDestination(href, ctx))
    .map((href): MenuEntry => {
      const known = byHref.get(href) ?? null;
      const d = DESTINATION_BY_HREF.get(href)!;
      return { href, label: known?.label ?? d.label, icon: d.icon, module: known };
    });
  const pinnedHrefs = new Set(pinned.map((p) => p.href));
  const hiddenKeys = new Set<ModuleKey>(layout.hidden.filter((k) => !ALWAYS_VISIBLE.has(k)));
  const rest = applyOrder(all, layout.order).filter((m) => !pinnedHrefs.has(m.href) && !isSettings(m.key));
  const shown = rest.filter((m) => !hiddenKeys.has(m.key));
  // El inicio del CRM se va si no queda ninguna sección del CRM a la vista.
  const crmLeft = all.some((m) => m.key === "crmAjustes") || shown.some((m) => m.workspace === "crm" && m.key !== "crmInicio") || pinned.some((p) => p.module?.workspace === "crm");
  const visible = shown.filter((m) => m.key !== "crmInicio" || crmLeft);
  return {
    pinned,
    sections: MENU_GROUPS.map((group) => {
      const items = visible.filter((m) => GROUP_OF[m.key] === group);
      return { group, workspace: items[0]?.workspace ?? (group.startsWith("crm") ? ("crm" as const) : ("clinica" as const)), items };
    }).filter((s) => s.items.length > 0),
    hidden: rest.filter((m) => hiddenKeys.has(m.key)),
    settings: all.find((m) => m.key === "configuracion") ?? null,
  };
}

// ── Cambios desde «Personalizar menú» ──────────────────────────────────────

export const isLocked = (key: ModuleKey) => ALWAYS_VISIBLE.has(key);

export function togglePin(layout: MenuLayout, href: string): MenuLayout {
  if (layout.pinned.includes(href)) return { ...layout, pinned: layout.pinned.filter((h) => h !== href) };
  if (layout.pinned.length >= MAX_PINNED) return layout;
  // Fijar algo oculto también lo muestra: al quitar el pin vuelve a su grupo.
  const key = DESTINATION_BY_HREF.get(href)?.module;
  return { ...layout, pinned: [...layout.pinned, href], hidden: key ? layout.hidden.filter((k) => k !== key) : layout.hidden };
}

export function toggleHidden(layout: MenuLayout, key: ModuleKey): MenuLayout {
  if (isLocked(key)) return layout;
  return { ...layout, hidden: layout.hidden.includes(key) ? layout.hidden.filter((k) => k !== key) : [...layout.hidden, key] };
}

function moveIn<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return list;
  const out = list.slice();
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** Mueve un fijado al lugar de otro fijado. */
export function movePinned(layout: MenuLayout, href: string, overHref: string): MenuLayout {
  return { ...layout, pinned: moveIn(layout.pinned, layout.pinned.indexOf(href), layout.pinned.indexOf(overHref)) };
}

/** Mueve un ítem al lugar de otro del mismo grupo. */
export function moveModule(ctx: AccessContext, layout: MenuLayout, key: ModuleKey, over: ModuleKey): MenuLayout {
  if (GROUP_OF[key] !== GROUP_OF[over]) return layout;
  const order = applyOrder(modulesFor({ ...ctx, hiddenModules: [] }), layout.order).map((m) => m.key);
  return { ...layout, order: moveIn(order, order.indexOf(key), order.indexOf(over)) };
}

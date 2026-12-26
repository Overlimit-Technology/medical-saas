/**
 * Panel de inicio personalizable (centro de operaciones de recepción).
 *
 * Registro de widgets: cada uno declara su permiso, sus tamaños y sus opciones. Para sumar un
 * módulo nuevo basta agregarlo aquí y registrar su componente en
 * src/presentation/recepcion/widgets/index.tsx. Sin consultas: lo usan el navegador y el servidor.
 */
import { z } from "zod";
import { hasPermission } from "@/lib/permissions";
import { canUseCaja, type AccessContext } from "@/lib/navigation";

export type WidgetKey = "kpis" | "agenda" | "waiting" | "tasks" | "cash" | "chats";
export type Span = { w: number; h: number };

const perm = (ctx: AccessContext, p: Parameters<typeof hasPermission>[2]) => hasPermission(ctx.role, ctx.permissions, p, ctx.isSuperAdmin === true);

const optionSchemas = {
  kpis: z.object({}),
  agenda: z
    .object({
      doctorIds: z.array(z.string().min(1)).max(50).default([]), // vacío = todos
      view: z.enum(["columns", "tabs"]).default("columns"),
      hideCancelled: z.boolean().default(true),
    }),
  waiting: z
    .object({
      thresholdMinutes: z.number().int().min(1).max(240).default(15),
      view: z.enum(["list", "cards"]).default("list"),
      sort: z.enum(["arrival", "appointment"]).default("arrival"),
      doctorId: z.string().nullable().default(null),
      sound: z.boolean().default(false),
    }),
  tasks: z
    .object({
      filter: z.enum(["today", "overdue", "done"]).default("today"),
      scope: z.enum(["mine", "team"]).default("mine"),
    }),
  cash: z.object({ movements: z.number().int().min(3).max(10).default(5) }),
  chats: z.object({ unreadOnly: z.boolean().default(false) }),
} as const;

export type WidgetOptions = { [K in WidgetKey]: z.infer<(typeof optionSchemas)[K]> };

export type WidgetDef = {
  key: WidgetKey;
  title: string;
  description: string;
  /** Quién puede usarlo. Si no puede, no aparece en la galería ni se dibuja. */
  allowed: (ctx: AccessContext) => boolean;
  defaultSpan: Span;
  minSpan: Span;
  /** Solo uno por panel (casi todos). */
  single: boolean;
};

export const WIDGETS: Record<WidgetKey, WidgetDef> = {
  kpis: { key: "kpis", title: "Indicadores del día", description: "Citas de hoy, confirmadas, por confirmar, en sala de espera y las que no vinieron.", allowed: (c) => perm(c, "AGENDA"), defaultSpan: { w: 4, h: 1 }, minSpan: { w: 2, h: 1 }, single: true },
  agenda: { key: "agenda", title: "Agenda del día", description: "Las citas de hoy por profesional, con acciones rápidas.", allowed: (c) => perm(c, "AGENDA"), defaultSpan: { w: 2, h: 3 }, minSpan: { w: 2, h: 2 }, single: true },
  waiting: { key: "waiting", title: "Sala de espera", description: "Quién llegó, cuánto lleva esperando y si ya lo llamaron.", allowed: (c) => perm(c, "AGENDA") || (c.role === "DOCTOR" && perm(c, "CLINICAL_VISITS")), defaultSpan: { w: 2, h: 3 }, minSpan: { w: 1, h: 2 }, single: true },
  tasks: { key: "tasks", title: "Tareas", description: "Lo pendiente de hoy, lo atrasado y lo hecho.", allowed: (c) => perm(c, "TAREAS"), defaultSpan: { w: 2, h: 2 }, minSpan: { w: 1, h: 2 }, single: true },
  cash: { key: "cash", title: "Caja", description: "Saldo del día, últimos movimientos y accesos para cobrar.", allowed: (c) => canUseCaja(c), defaultSpan: { w: 2, h: 2 }, minSpan: { w: 1, h: 2 }, single: true },
  chats: { key: "chats", title: "Chats recientes", description: "Últimas conversaciones de pacientes y no leídos.", allowed: (c) => perm(c, "CHAT_META"), defaultSpan: { w: 2, h: 2 }, minSpan: { w: 1, h: 2 }, single: true },
};

export const WIDGET_KEYS = Object.keys(WIDGETS) as WidgetKey[];
export const GRID_COLS = 4;
export const MAX_ROWS = 4;

export type PanelWidget = { id: string; key: WidgetKey; w: number; h: number; options: Record<string, unknown> };
export type PanelLayout = { version: 1; widgets: PanelWidget[] };

const widgetSchema = z.object({
  id: z.string().min(1).max(40),
  key: z.enum(["kpis", "agenda", "waiting", "tasks", "cash", "chats"]),
  w: z.number().int().min(1).max(GRID_COLS),
  h: z.number().int().min(1).max(MAX_ROWS),
  options: z.record(z.string(), z.unknown()).default({}),
});
export const layoutSchema = z.object({ version: z.literal(1), widgets: z.array(widgetSchema).max(24) });

/** Opciones validadas de un widget (con sus valores por defecto si faltan o vienen mal). */
export function optionsOf<K extends WidgetKey>(key: K, raw: unknown): WidgetOptions[K] {
  const parsed = optionSchemas[key].safeParse(raw ?? {});
  return (parsed.success ? parsed.data : optionSchemas[key].parse({})) as WidgetOptions[K];
}

/** Ajusta tamaño y opciones de un widget a lo que su definición permite. */
export function normalizeWidget(wd: PanelWidget): PanelWidget {
  const def = WIDGETS[wd.key];
  return {
    id: wd.id,
    key: wd.key,
    w: Math.min(GRID_COLS, Math.max(def.minSpan.w, Math.round(wd.w))),
    h: Math.min(MAX_ROWS, Math.max(def.minSpan.h, Math.round(wd.h))),
    options: optionsOf(wd.key, wd.options) as Record<string, unknown>,
  };
}

const make = (key: WidgetKey, span?: Span): PanelWidget => normalizeWidget({ id: key, key, ...(span ?? WIDGETS[key].defaultSpan), options: {} });

/** Panel de fábrica: indicadores arriba, agenda y sala de espera al centro, tareas, caja y chats abajo. */
export const FACTORY_LAYOUT: PanelLayout = {
  version: 1,
  widgets: [make("kpis"), make("agenda"), make("waiting"), make("tasks"), make("cash"), make("chats")],
};

/** Lee un layout guardado; quita lo inválido y lo que la persona no puede usar. null si no sirve. */
export function readLayout(raw: unknown, ctx: AccessContext): PanelLayout | null {
  const parsed = layoutSchema.safeParse(raw);
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const widgets = parsed.data.widgets
    .filter((w) => WIDGETS[w.key].allowed(ctx))
    .filter((w) => (WIDGETS[w.key].single ? !seen.has(w.key) && seen.add(w.key) : true))
    .map((w) => normalizeWidget(w as PanelWidget));
  return { version: 1, widgets };
}

/** Widgets que la persona puede agregar. */
export const availableWidgets = (ctx: AccessContext) => WIDGET_KEYS.filter((k) => WIDGETS[k].allowed(ctx)).map((k) => WIDGETS[k]);

/** ¿Tiene sentido mostrarle el panel de widgets? (algún widget operativo disponible) */
export const hasPanel = (ctx: AccessContext) => availableWidgets(ctx).length > 0;

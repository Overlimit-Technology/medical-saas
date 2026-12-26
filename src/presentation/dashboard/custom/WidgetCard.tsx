"use client";

import Link from "next/link";
import { memo, useCallback, useMemo, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight, Settings2 } from "lucide-react";
import { METRIC_BY_ID, type MetricDef, type MetricResult, type Span, type WidgetConfig } from "@/lib/dashboard/catalog";
import { PERIOD_LABEL, previousLabel, type PeriodKey } from "@/lib/dashboard/period";
import { EmptyState } from "@/presentation/ui/zs";
import { DonutChart, HBarChart, ListChart, SeriesChart, StackChart, TableChart } from "./charts";
import Figure from "./Figure";
import { IconBadge, iconOf } from "./icons";
import { FilesWidget, ShortcutWidget } from "./tools";
import { toRows } from "./format";

export type WidgetData = MetricResult | { error: string } | undefined;

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export function WidgetBody({
  widget,
  span,
  data,
  period,
  onUpdate,
  interactive = false,
}: {
  widget: WidgetConfig;
  span: Span;
  data: WidgetData;
  period: PeriodKey;
  /** Herramientas que guardan contenido (archivos): cambian su propio widget. */
  onUpdate?: (patch: Partial<WidgetConfig>) => void;
  /** false en modo editar y en las vistas previas: los enlaces y botones internos no responden. */
  interactive?: boolean;
}) {
  const def = METRIC_BY_ID.get(widget.metric);
  if (!def) return <EmptyState title="Esta métrica ya no existe">Quita el widget o cambia su métrica.</EmptyState>;
  if (def.shape === "tool") {
    return widget.chart === "files" ? (
      <FilesWidget widget={widget} span={span} onUpdate={onUpdate} interactive={interactive} />
    ) : (
      <ShortcutWidget widget={widget} span={span} interactive={interactive} />
    );
  }
  if (data === undefined) return <ChartSkeleton chart={widget.chart} />;
  if ("error" in data) return <p className="text-[13px] text-[#b91c1c]">{data.error}</p>;

  const higherIsBetter = def.higherIsBetter !== false;
  const chart = <ChartFor widget={widget} span={span} data={data} period={period} unit={def.unit} higherIsBetter={higherIsBetter} />;
  // Las cifras (KPI, tendencia, anillo) no se desmontan: cuentan del valor anterior al nuevo.
  // Lineas, areas y columnas tampoco: sus valores se transforman (useMorph en charts.tsx).
  const morphs = widget.chart === "line" || widget.chart === "area" || widget.chart === "bar";
  return widget.chart === "kpi" || widget.chart === "spark" || widget.chart === "ring" || morphs ? chart : <Redraw data={data}>{chart}</Redraw>;
}

/** Silueta del grafico mientras llegan los datos: el mismo tipo de grafico, en gris y con brillo. */
const SKEL_BARS = [0.45, 0.7, 0.55, 0.85, 0.6, 0.95, 0.75, 0.5];
function ChartSkeleton({ chart }: { chart: WidgetConfig["chart"] }) {
  const bone = "zs-skel rounded-lg";
  let body: React.ReactNode;
  switch (chart) {
    case "bar":
      body = (
        <div className="flex h-full items-end gap-2 pt-4">
          {SKEL_BARS.map((h, i) => (
            <span key={i} className={cx(bone, "flex-1 rounded-t-md rounded-b-none")} style={{ height: `${h * 100}%`, animationDelay: `${i * 60}ms` }} />
          ))}
        </div>
      );
      break;
    case "line":
    case "area":
      body = (
        <div className="relative h-full overflow-hidden rounded-lg">
          <span className={cx(bone, "absolute inset-0 rounded-lg opacity-60")} style={{ clipPath: "polygon(0 70%, 12% 58%, 26% 64%, 40% 42%, 55% 50%, 70% 28%, 85% 36%, 100% 18%, 100% 100%, 0 100%)" }} />
        </div>
      );
      break;
    case "donut":
    case "ring":
      body = (
        <div className="flex h-full items-center gap-5">
          <span className={cx(bone, "aspect-square h-full max-h-[150px] rounded-full")} style={{ WebkitMask: "radial-gradient(circle, transparent 54%, #000 55%)", mask: "radial-gradient(circle, transparent 54%, #000 55%)" }} />
          {chart === "donut" ? (
            <span className="flex flex-1 flex-col gap-2.5">
              {[0.9, 0.7, 0.8, 0.55].map((w, i) => (
                <span key={i} className={cx(bone, "h-3")} style={{ width: `${w * 100}%`, animationDelay: `${i * 80}ms` }} />
              ))}
            </span>
          ) : null}
        </div>
      );
      break;
    case "hbar":
    case "stack":
    case "table":
    case "list":
      body = (
        <div className="flex h-full flex-col gap-3 pt-1">
          {[0.95, 0.75, 0.85, 0.6, 0.7].map((w, i) => (
            <span key={i} className={cx(bone, "h-3.5")} style={{ width: `${w * 100}%`, animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
      );
      break;
    default:
      body = (
        <div className="flex h-full flex-col justify-end gap-3">
          <span className={cx(bone, "h-8 w-2/5")} />
          <span className={cx(bone, "h-3 w-3/5")} style={{ animationDelay: "120ms" }} />
        </div>
      );
  }
  return (
    <div className="zs-skel-wrap h-full" aria-busy="true" aria-label="Cargando">
      {body}
    </div>
  );
}

/** Firma corta de los datos: si cambia (otro periodo, otra metrica), el grafico se vuelve a dibujar. */
const signatureOf = (data: MetricResult) =>
  data.shape === "trend"
    ? `t${data.value}|${data.series.map((p) => p.value).join(",")}`
    : data.shape === "breakdown"
      ? `b${data.items.map((i) => i.value).join(",")}`
      : data.shape === "list"
        ? `l${data.rows.map((r) => r.id).join(",")}`
        : `s${"value" in data ? data.value : 0}`;

/**
 * Las cifras pasan del valor anterior al nuevo por si solas; los graficos se montan de nuevo con la
 * firma como key, asi barras, lineas y donas se dibujan otra vez. Despues de la primera vez van sin
 * esperar la entrada de la tarjeta (zs-refresh).
 */
function Redraw({ data, children }: { data: MetricResult; children: React.ReactNode }) {
  const sig = signatureOf(data);
  const first = useRef(sig);
  return (
    <div key={sig} className={cx("h-full", sig !== first.current && "zs-refresh")}>
      {children}
    </div>
  );
}

/** Qué dice una lista vacía, cuando «Nada pendiente» no lo explica. */
const LIST_EMPTY: Record<string, string> = {
  agenda_today: "No hay citas para hoy",
  supplies_running_out: "No falta nada por ahora",
  upcoming_events: "Sin eventos en los próximos 30 días",
  kine_room: "Nadie en sala ni por llegar",
  patients_without_next: "Todos tienen su próxima hora",
};

function ChartFor({ widget, span, data, period, unit, higherIsBetter }: { widget: WidgetConfig; span: Span; data: MetricResult; period: PeriodKey; unit: MetricDef["unit"]; higherIsBetter: boolean }) {
  const def = { unit, higherIsBetter };

  if (data.unavailable) {
    return <EmptyState title="Sin datos">{data.unavailable}</EmptyState>;
  }
  if (data.shape === "list") {
    return <ListChart rows={data.rows} empty={LIST_EMPTY[widget.metric] ?? "Nada pendiente"} />;
  }
  if (data.shape === "breakdown" && !data.items.length && widget.chart !== "kpi") {
    return <EmptyState title="Sin datos en este periodo">Prueba con un periodo más largo.</EmptyState>;
  }

  switch (widget.chart) {
    case "kpi":
    case "spark":
    case "ring":
      return (
        <Figure
          chart={widget.chart}
          span={span}
          result={data}
          unit={def.unit}
          higherIsBetter={higherIsBetter}
          goal={widget.goal}
          compareLabel={previousLabel(period)}
        />
      );
    case "line":
    case "area":
    case "bar":
      return (
        <SeriesChart
          // Si cambia la cantidad de tramos (semana -> año) no hay como transformar punto a punto: se vuelve a dibujar.
          key={data.shape === "trend" ? data.series.length : data.shape === "breakdown" ? data.items.length : 0}
          type={widget.chart}
          unit={def.unit}
          points={data.shape === "trend" ? data.series : data.shape === "breakdown" ? data.items : []}
          previous={data.shape === "trend" ? data.previousSeries : undefined}
        />
      );
    case "hbar":
      return data.shape === "breakdown" ? <HBarChart items={data.items} unit={def.unit} /> : null;
    case "donut":
      return data.shape === "breakdown" ? <DonutChart items={data.items} total={data.total} unit={def.unit} /> : null;
    case "stack":
      return data.shape === "breakdown" ? <StackChart items={data.items} total={data.total} unit={def.unit} /> : null;
    case "table":
      return <TableChart rows={toRows(data)} unit={def.unit} header={data.shape === "trend" ? "Tramo" : "Categoría"} />;
    default:
      return null;
  }
}

/** Las seis motas del asa, como en Parrilla. */
function GripDots() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="5" cy="4" r="1.4" />
      <circle cx="11" cy="4" r="1.4" />
      <circle cx="5" cy="8" r="1.4" />
      <circle cx="11" cy="8" r="1.4" />
      <circle cx="5" cy="12" r="1.4" />
      <circle cx="11" cy="12" r="1.4" />
    </svg>
  );
}

const titleOf = (widget: WidgetConfig, def: MetricDef | undefined) => widget.title || def?.label || "Widget";
const LIST_WHEN: Record<string, string> = { agenda_today: "Hoy", upcoming_events: "Próximos 30 días", branch_comparison: "Últimos 30 días" };
function subtitleOf(widget: WidgetConfig, def: MetricDef | undefined) {
  if (widget.metric === "equipment_status") return "Ahora";
  const timeless = def?.shape === "snapshot" || def?.shape === "list";
  return timeless ? (LIST_WHEN[widget.metric] ?? "Ahora") : widget.period ? `${PERIOD_LABEL[widget.period]} actual` : null;
}
/** En la casilla minima (3x3) no cabe el subtitulo. */
const fitsSubtitle = (w: number, h: number) => !(w <= 3 && h <= 3);

export type WidgetCardProps = {
  widget: WidgetConfig;
  /** Casillas a dibujar: las guardadas o, mientras se arrastra el tirador, las del hueco donde va a quedar. */
  w: number;
  h: number;
  data: WidgetData;
  /** Periodo efectivo del widget (el propio o el del panel). */
  period: PeriodKey;
  /** Orden en la entrada escalonada. */
  k: number;
  /** Modo edición: aparecen el engranaje y la ×, y el contenido deja de responder. */
  editing: boolean;
  /** En la rejilla entera el widget se arrastra y cambia de tamaño; mas angosto, solo fluye. */
  movable: boolean;
  moving?: boolean;
  resizing?: boolean;
  born?: boolean;
  leaving?: boolean;
  bouncing?: boolean;
  /** El panel coloca cada widget escribiendo su transform, width y height: necesita el elemento. */
  register: (id: string, el: HTMLElement | null) => void;
  onGripDown: (id: string, e: ReactPointerEvent<HTMLElement>) => void;
  onHandleDown: (id: string, e: ReactPointerEvent<HTMLElement>) => void;
  onGripKey: (id: string, e: ReactKeyboardEvent<HTMLElement>) => void;
  onHandleKey: (id: string, e: ReactKeyboardEvent<HTMLElement>) => void;
  onRemove: (id: string) => void;
  onConfigure: (id: string) => void;
  onUpdate: (id: string, patch: Partial<WidgetConfig>) => void;
};

/**
 * Un widget del panel, a la manera de Parrilla. Solo en modo edición la cabecera es el asa (se arrastra desde
 * ahi), aparecen la × y el engranaje y el tirador de la esquina cambia el tamaño. Donde va y cuanto mide
 * lo escribe el panel directo en el elemento; aqui solo se dibuja la tarjeta.
 */
function WidgetCard({
  widget,
  w,
  h,
  data,
  period,
  k,
  editing,
  movable,
  moving,
  resizing,
  born,
  leaving,
  bouncing,
  register,
  onGripDown,
  onHandleDown,
  onGripKey,
  onHandleKey,
  onRemove,
  onConfigure,
  onUpdate,
}: WidgetCardProps) {
  const id = widget.id;
  const def = METRIC_BY_ID.get(widget.metric);
  const title = titleOf(widget, def);
  const subtitle = subtitleOf(widget, def);
  const shortcut = widget.chart === "shortcut";
  const span = useMemo<Span>(() => ({ w, h }), [w, h]);
  const ref = useCallback((el: HTMLElement | null) => register(id, el), [register, id]);
  const update = useCallback((patch: Partial<WidgetConfig>) => onUpdate(id, patch), [onUpdate, id]);

  return (
    <article
      ref={ref}
      data-wid={id}
      id={`widget-${id}`}
      role="listitem"
      aria-label={title}
      aria-hidden={leaving || undefined}
      className={cx("pa-w group", moving && "is-mueve", resizing && "is-tamano", born && "is-nace", leaving && "is-sale", bouncing && "is-rebota")}
      style={{ "--k": k } as CSSProperties}
    >
      <div
        className={cx(
          "pa-cara zs-glass relative flex h-full min-w-0 flex-col rounded-[var(--radius-card)] p-5 max-sm:p-4",
          !moving && !resizing && "hover:-translate-y-0.5 hover:bg-[var(--glass-bg-hover)] hover:shadow-[var(--glass-shadow-hover)]"
        )}
      >
        <header
          className={cx("pa-cab flex items-center gap-2.5", shortcut ? "absolute inset-x-5 top-4 z-[1] h-8 max-sm:inset-x-4" : "relative mb-3", movable && "is-movible", editing ? !shortcut && "pr-[70px]" : def?.href && !shortcut && "pr-10")}
          onPointerDown={movable ? (e) => onGripDown(id, e) : undefined}
        >
          {movable ? (
            <button type="button" className="pa-grip" aria-label={`Mover ${title} (flechas)`} title="Arrastra para mover" onKeyDown={(e) => onGripKey(id, e)}>
              <GripDots />
            </button>
          ) : null}
          {shortcut ? (
            // El acceso directo muestra su icono y nombre en grande: la cabecera solo lleva el asa y las acciones.
            <span className="flex-1" />
          ) : (
            <>
              <IconBadge icon={iconOf(widget)} className="group-hover:-rotate-6 group-hover:scale-105" />
              <div className="min-w-0 flex-1" title={title}>
                <h2 className="line-clamp-2 font-display text-[15.5px] font-bold leading-[1.2] tracking-[-0.2px] text-slate-900">{title}</h2>
                {subtitle && fitsSubtitle(w, h) ? <span className="block truncate text-xs text-slate-500">{subtitle}</span> : null}
              </div>
            </>
          )}
          <div className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {editing ? (
            <span className="pa-ocultas flex items-center gap-0.5 rounded-full bg-white/90 p-0.5 shadow-[0_2px_8px_-2px_rgba(13,27,42,.18)] backdrop-blur-md">
              <button
                type="button"
                data-no-drag
                onClick={() => onConfigure(id)}
                className="grid h-7 w-7 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-accent-deep"
                aria-label={`Ajustar ${title}`}
                title="Ajustar"
              >
                <Settings2 className="h-4 w-4" strokeWidth={1.8} />
              </button>
              <button type="button" data-no-drag onClick={() => onRemove(id)} className="pa-x" aria-label={`Quitar ${title}`} title="Quitar">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </span>
            ) : null}
            {!editing && def?.href && !shortcut ? (
              <Link
                href={def.href}
                data-no-drag
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200 bg-white/60 text-slate-500 transition hover:border-accent hover:text-accent-deep"
                aria-label={`Ir a ${title}`}
              >
                <ArrowUpRight className="h-4 w-4" strokeWidth={1.8} />
              </Link>
            ) : null}
          </div>
        </header>

        <div className="zs-w-body min-h-0 flex-1 overflow-hidden">
          <WidgetBody widget={widget} span={span} data={data} period={period} onUpdate={update} interactive={!leaving && !editing} />
        </div>
      </div>

      {movable ? (
        <button
          type="button"
          className="pa-tirador"
          aria-label={`Cambiar el tamaño de ${title} (flechas)`}
          title="Arrastra para cambiar el tamaño"
          onPointerDown={(e) => onHandleDown(id, e)}
          onKeyDown={(e) => onHandleKey(id, e)}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M10 4L4 10M10 8l-2 2" />
          </svg>
        </button>
      ) : null}
    </article>
  );
}

export default memo(WidgetCard);

/**
 * La misma tarjeta, quieta y sin botones: la del widget nuevo que se trae desde la galeria, con datos de ejemplo.
 */
export function StaticFace({ widget, data, period }: { widget: WidgetConfig; data: WidgetData; period: PeriodKey }) {
  const def = METRIC_BY_ID.get(widget.metric);
  const title = titleOf(widget, def);
  const span = { w: widget.w, h: widget.h };
  return (
    <div className="pa-cara zs-glass relative flex h-full min-w-0 flex-col rounded-[var(--radius-card)] p-5">
      {widget.chart !== "shortcut" ? (
        <header className="relative mb-3 flex items-center gap-2.5">
          <span className="pa-grip" aria-hidden="true">
            <GripDots />
          </span>
          <IconBadge icon={iconOf(widget)} />
          <h2 className="min-w-0 flex-1 truncate font-display text-[15.5px] font-bold leading-snug tracking-[-0.2px] text-slate-900">{title}</h2>
        </header>
      ) : null}
      <div className="zs-w-body min-h-0 flex-1 overflow-hidden">
        <WidgetBody widget={widget} span={span} data={data} period={period} />
      </div>
    </div>
  );
}

"use client";

import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "./cn";
import { CountUp } from "./Celebrate";

/** Tarjeta base. `glass` aplica la tarjeta translúcida de zensya.cl (sobre fondos con color o imagen). */
export function Card({
  glass: _glass, // todas las tarjetas son de vidrio; se acepta por compatibilidad
  padded = true,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { glass?: boolean; padded?: boolean }) {
  return (
    <div
      data-glass={_glass ? "strong" : undefined}
      className={cn("zs-glass relative min-w-0 rounded-[var(--radius-card)] max-sm:rounded-[20px]", padded && "p-6 max-sm:p-[18px]", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Cabecera de tarjeta: título, descripción corta y acción opcional a la derecha. */
export function CardHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="font-display text-lg font-bold leading-snug tracking-[-0.3px] text-ink">{title}</h3>
        {description ? <p className="mt-0.5 text-sm text-ink-2">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export type KpiCardProps = {
  label: string;
  /** null = no hay dato todavía: se muestra "Sin datos aún", nunca un número inventado. */
  value: number | null;
  format?: (n: number) => string;
  /** Valor del período anterior para comparar. */
  previous?: number | null;
  /** Texto del período anterior: "vs semana pasada". */
  comparisonLabel?: string;
  /** true si subir es malo (inasistencias, cobros pendientes). */
  lowerIsBetter?: boolean;
  icon?: LucideIcon;
  /** Destaca la tarjeta (borde de marca). Úsalo en una sola por fila. */
  highlight?: boolean;
  /** Aclaración corta cuando la cifra no se compara. */
  hint?: string;
  onClick?: () => void;
};

/** Tarjeta de indicador con comparación contra el período anterior. */
export function KpiCard({ label, value, format, previous, comparisonLabel = "vs período anterior", lowerIsBetter, icon: Icon, highlight, hint, onClick }: KpiCardProps) {
  const hasDelta = value !== null && previous !== null && previous !== undefined && previous !== 0;
  const delta = hasDelta ? ((value - previous) / Math.abs(previous)) * 100 : 0;
  const flat = hasDelta && Math.abs(delta) < 0.5;
  const good = flat ? null : lowerIsBetter ? delta < 0 : delta > 0;
  const DeltaIcon = flat ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-full min-h-[124px] w-full flex-col justify-between rounded-2xl border bg-surface p-4 text-left shadow-card transition duration-base ease-brand",
        highlight ? "border-accent-strong ring-1 ring-accent-strong" : "border-line",
        onClick && "hover:-translate-y-0.5 hover:shadow-pop",
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium text-ink-2">
        {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
        {label}
      </span>
      {value === null ? (
        <span className="mt-3 text-sm text-ink-3">Sin datos aún</span>
      ) : (
        <span className="mt-2 font-display text-[28px] font-bold leading-tight text-ink">
          <CountUp value={value} format={format} />
        </span>
      )}
      {hasDelta ? (
        <span className="mt-2 flex items-center gap-1.5 text-xs text-ink-3">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold",
              good === null ? "bg-surface-2 text-ink-2" : good ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
            )}
          >
            <DeltaIcon className="h-3 w-3" aria-hidden />
            {Math.abs(delta).toFixed(1).replace(".", ",")}%
          </span>
          {comparisonLabel}
        </span>
      ) : hint ? (
        <span className="mt-2 text-xs text-ink-3">{hint}</span>
      ) : value !== null && previous !== undefined ? (
        <span className="mt-2 text-xs text-ink-3">Sin datos del período anterior para comparar</span>
      ) : null}
    </Tag>
  );
}

/** Barra de progreso con texto: "Atendidos hoy 7 / 45". */
export function ProgressBar({ value, max, label, detail }: { value: number; max: number; label: string; detail?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-ink-2">{label}</span>
        <span className="font-display font-bold tabular-nums text-ink">
          {value}
          <span className="font-sans text-xs font-normal text-ink-3"> / {max}</span>
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-spring" style={{ width: `${pct}%` }} />
      </div>
      {detail ? <p className="mt-1.5 text-xs text-ink-3">{detail}</p> : null}
    </div>
  );
}

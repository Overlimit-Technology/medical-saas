"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

export type ChipProps = {
  label: string;
  /** Cuántos hay; se muestra al lado. Con 0 se muestra atenuado. */
  count?: number;
  selected?: boolean;
  icon?: LucideIcon;
  onClick?: () => void;
  className?: string;
};

/** Filtro tipo píldora con contador ("Por confirmar · 5"). Úsalos en fila, uno seleccionado a la vez o varios. */
export function Chip({ label, count, selected, icon: Icon, onClick, className }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium",
        "transition-[background-color,color,border-color,box-shadow] duration-200",
        selected ? "border-[#0d1b2a] bg-[#0d1b2a] text-white shadow-[0_8px_18px_-10px_rgba(13,27,42,.6)]" : "border-white/80 bg-white/70 text-slate-600 shadow-[0_2px_8px_-4px_rgba(13,27,42,.18)] backdrop-blur-md hover:border-[#50c9d5] hover:bg-white hover:text-slate-900",
        className,
      )}
    >
      {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
      {label}
      {count !== undefined ? (
        <span
          className={cn(
            "min-w-[20px] rounded-full px-1.5 text-center text-xs tabular-nums leading-5",
            selected ? "bg-white/20" : count === 0 ? "bg-surface-2 text-ink-3" : "bg-surface-2 text-ink",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

export type ActionChipProps = {
  /** Frase con número que dice qué hacer: "5 citas sin confirmar". */
  label: string;
  icon?: LucideIcon;
  tone?: "neutral" | "accent" | "warning" | "danger";
  onClick?: () => void;
  href?: string;
};

const ACTION_TONE = {
  neutral: "border-line bg-surface text-ink hover:bg-surface-2",
  accent: "border-transparent bg-accent-soft text-accent-strong hover:brightness-[0.97]",
  warning: "border-transparent bg-warning-soft text-warning hover:brightness-[0.97]",
  danger: "border-transparent bg-danger-soft text-danger hover:brightness-[0.97]",
};

/** Chip accionable del Inicio: lleva directo a resolver algo. Si el número es 0, no lo muestres. */
export function ActionChip({ label, icon: Icon, tone = "neutral", onClick, href }: ActionChipProps) {
  const cls = cn(
    "inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-medium transition duration-fast ease-brand hover:-translate-y-px",
    ACTION_TONE[tone],
  );
  const inner = (
    <>
      {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
      {label}
    </>
  );
  return href ? (
    <a href={href} className={cls}>{inner}</a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>{inner}</button>
  );
}

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  accent: "bg-accent-soft text-accent-strong",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

/** Etiqueta de estado. Siempre con texto ("Confirmada"), nunca solo color. */
export function Badge({ tone = "neutral", dot, children, className }: { tone?: BadgeTone; dot?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5", BADGE_TONE[tone], className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Contador pequeño para la barra lateral. No se muestra si es 0. */
export function CountBadge({ value, tone = "accent" }: { value: number; tone?: "accent" | "danger" }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "ml-auto min-w-[22px] rounded-full px-1.5 text-center text-xs font-semibold tabular-nums leading-[22px] animate-pop",
        tone === "danger" ? "bg-danger text-on-danger" : "bg-accent text-on-accent",
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

"use client";

import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";
import { Loader2 } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "soft" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** md (44 px) por defecto: área táctil cómoda. sm (36 px) solo en barras densas de escritorio. */
  size?: ButtonSize;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  /** Muestra un indicador y bloquea el botón, sin cambiar su ancho. */
  loading?: boolean;
  fullWidth?: boolean;
  /** Cuadrado (solo ícono). Lo usa IconButton. */
  square?: boolean;
};

const VARIANT: Record<ButtonVariant, string> = {
  primary: "zs-magnetic border border-[#50c9d5] bg-[#50c9d5] text-[#080b04] hover:-translate-y-0.5 hover:shadow-[0_14px_32px_rgba(80,201,213,.32)]",
  secondary: "border border-white/80 bg-white/70 text-slate-900 shadow-[0_2px_8px_-4px_rgba(13,27,42,.18)] backdrop-blur-md hover:-translate-y-0.5 hover:border-[#50c9d5] hover:bg-white",
  ghost: "border border-transparent text-slate-600 hover:bg-white/70 hover:text-slate-900",
  soft: "border border-[#50c9d5] bg-white/40 text-[#17656c] hover:bg-[#50c9d5] hover:text-[#080b04]",
  danger: "border border-white/80 bg-white/60 text-[#b91c1c] hover:border-[#b91c1c] hover:bg-white",
};

const SQUARE: Record<ButtonSize, string> = { sm: "h-9 w-9", md: "h-11 w-11", lg: "h-12 w-12" };

const SIZE: Record<ButtonSize, string> = {
  sm: "h-[38px] gap-1.5 px-4 text-sm",
  md: "h-11 gap-2 px-5 text-[15px]",
  lg: "h-12 gap-2 px-[22px] text-[15px]",
};

/** Botón píldora de Zensya. Una sola acción principal (variant="primary") por pantalla. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", icon: Icon, iconRight: IconRight, loading, fullWidth, square, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-display font-medium",
        "transition-[transform,box-shadow,background-color,color,border-color] duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)] active:scale-[0.98]",
        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#50c9d5]/40",
        "disabled:pointer-events-none disabled:opacity-45",
        VARIANT[variant],
        square ? SQUARE[size] : SIZE[size],
        fullWidth && "w-full",
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : Icon ? <Icon className="h-4 w-4" aria-hidden strokeWidth={2.2} /> : null}
      {children}
      {IconRight && !loading ? <IconRight className="h-4 w-4" aria-hidden strokeWidth={2.2} /> : null}
    </button>
  );
});

export type IconButtonProps = Omit<ButtonProps, "children" | "icon" | "iconRight" | "fullWidth"> & {
  icon: LucideIcon;
  /** Obligatorio: es lo que lee el lector de pantalla y el texto al pasar el cursor. */
  label: string;
};

/** Botón solo con ícono. Siempre lleva `label` (no hay botones mudos). */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = "ghost", size = "md", className, ...rest },
  ref,
) {
  return (
    <Button ref={ref} variant={variant} size={size} square aria-label={label} title={label} className={className} {...rest}>
      <Icon className="h-[18px] w-[18px]" aria-hidden strokeWidth={2} />
    </Button>
  );
});

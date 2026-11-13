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
  primary: "bg-accent text-on-accent shadow-[0_1px_0_rgb(255_255_255/0.4)_inset] hover:brightness-105 active:brightness-95",
  secondary: "border border-line bg-surface text-ink hover:bg-surface-2",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  soft: "bg-accent-soft text-accent-strong hover:brightness-[0.97]",
  danger: "bg-danger text-on-danger hover:brightness-110 active:brightness-95",
};

const SQUARE: Record<ButtonSize, string> = { sm: "h-9 w-9", md: "h-11 w-11", lg: "h-12 w-12" };

const SIZE: Record<ButtonSize, string> = {
  sm: "h-9 gap-1.5 px-3.5 text-sm",
  md: "h-11 gap-2 px-5 text-sm",
  lg: "h-12 gap-2 px-6 text-base",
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
        "relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-semibold",
        "transition-[filter,background-color,color,transform] duration-fast ease-brand active:scale-[0.98]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
        "disabled:pointer-events-none disabled:opacity-50",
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

"use client";

import { cloneElement, forwardRef, isValidElement, useId } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

type FieldProps = {
  /** Etiqueta visible siempre (nunca solo el texto de ayuda dentro del campo). */
  label: string;
  /** Texto que quita dudas: formato esperado, para qué se usa. */
  hint?: string;
  /** Mensaje de error que dice cómo arreglarlo: "Escribe el RUT con guion, por ejemplo 12.345.678-9". */
  error?: string | null;
  required?: boolean;
  /** Muestra "(opcional)" junto a la etiqueta. */
  optional?: boolean;
  className?: string;
  children: React.ReactElement;
};

/** Envuelve un control con su etiqueta, ayuda y error, enlazados para lectores de pantalla. */
export function Field({ label, hint, error, required, optional, className, children }: FieldProps) {
  const autoId = useId();
  const id = (isValidElement(children) && (children.props as { id?: string }).id) || autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {required ? <span className="ml-0.5 text-danger" aria-hidden>*</span> : null}
        {optional ? <span className="ml-1.5 font-normal text-ink-3">(opcional)</span> : null}
      </label>
      {cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        required,
        invalid: Boolean(error),
      })}
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-danger animate-fade">{error}</p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

const controlBase =
  "w-full rounded-xl border bg-white/70 text-[15px] text-ink shadow-[inset_0_1px_2px_rgba(13,27,42,.06)] outline-none transition duration-200 placeholder:text-slate-500 hover:bg-white/85 focus:border-[#50c9d5] focus:bg-white focus:ring-[3px] focus:ring-[#50c9d5]/25 disabled:cursor-not-allowed disabled:bg-white/40 disabled:text-ink-3";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  icon?: LucideIcon;
  invalid?: boolean;
  /** Texto o elemento fijo a la derecha (p. ej. "$" o un botón). */
  trailing?: React.ReactNode;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon: Icon, invalid, trailing, className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      {Icon ? <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden /> : null}
      <input
        ref={ref}
        className={cn(
          controlBase,
          "h-11 px-3.5",
          Icon && "pl-10",
          trailing ? "pr-12" : undefined,
          invalid ? "border-danger focus:border-danger focus:ring-danger/20" : "border-white/80",
          className,
        )}
        {...rest}
      />
      {trailing ? <div className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</div> : null}
    </div>
  );
});

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, rows = 4, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      className={cn(controlBase, "px-3.5 py-2.5 leading-6", invalid ? "border-danger" : "border-white/80", className)}
      {...rest}
    />
  );
});

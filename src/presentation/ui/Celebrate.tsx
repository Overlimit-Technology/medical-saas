"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn, prefersReducedMotion } from "./cn";

/**
 * Número que rueda hasta su valor (como un odómetro). Para KPIs y el total de la caja.
 * Con "reducir movimiento" muestra el valor final directo.
 */
export function CountUp({
  value,
  format = (n) => Math.round(n).toLocaleString("es-CL"),
  durationMs = 700,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  durationMs?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    if (prefersReducedMotion() || start === value) {
      from.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(start + (value - start) * eased);
      if (p < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);

  return <span className={cn("tabular-nums", className)}>{format(shown)}</span>;
}

/** Formato de pesos chilenos: 385000 → "$385.000". */
export const formatCLP = (n: number) => `${Math.round(n) < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-CL")}`;

/**
 * Círculo de logro: el ✓ se dibuja, el círculo rebota y un anillo se expande.
 * Para los momentos clave: completar una tarea, cerrar la caja, confirmar una cita.
 * Cambia `play` a true para dispararlo; no bloquea nada mientras se anima (600 ms).
 */
export function SuccessCheck({ play, size = 56, className }: { play: boolean; size?: number; className?: string }) {
  return (
    <span className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }} aria-hidden>
      {play ? <span className="absolute inset-0 rounded-full bg-success/30 animate-burst" /> : null}
      <span
        className={cn(
          "relative flex h-full w-full items-center justify-center rounded-full transition-[background-color,transform] duration-slow ease-spring",
          play ? "scale-100 bg-success text-white" : "scale-90 bg-surface-2 text-ink-3",
        )}
      >
        {play ? (
          <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="24" strokeDashoffset="24" className="animate-draw" />
          </svg>
        ) : (
          <Check style={{ width: size * 0.45, height: size * 0.45 }} />
        )}
      </span>
    </span>
  );
}

/**
 * Casilla redonda para completar algo (tarea, paso). Al marcar: se llena con resorte y el ✓ se dibuja.
 */
export function CompleteToggle({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="group relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
    >
      {checked ? <span className="absolute inset-2 rounded-full bg-success/30 animate-burst" aria-hidden /> : null}
      <span
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-[background-color,border-color,transform] duration-base ease-spring",
          checked ? "scale-100 border-success bg-success text-white" : "border-ink-3/60 group-hover:scale-110 group-hover:border-success",
        )}
      >
        {checked ? (
          <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="24" strokeDashoffset="24" className="animate-draw" />
          </svg>
        ) : null}
      </span>
    </button>
  );
}

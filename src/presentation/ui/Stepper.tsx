"use client";

import { cn } from "./cn";

export type Step = { key: string; label: string; description?: string };

/**
 * Pasos de un flujo largo (liquidaciones: Horas → Ajustes → Revisar → Aprobar).
 * Regla: un solo botón principal "Siguiente" fuera del stepper; los pasos hechos se pueden revisar con clic.
 */
export function Stepper({
  steps,
  current,
  onStepClick,
}: {
  steps: Step[];
  /** Índice del paso actual (0 = primero). */
  current: number;
  /** Permite volver a un paso ya hecho. */
  onStepClick?: (index: number) => void;
}) {
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 0;
  return (
    <nav aria-label="Pasos">
      <p className="mb-3 text-sm text-ink-2 sm:hidden">
        Paso {current + 1} de {steps.length}: <span className="font-semibold text-ink">{steps[current]?.label}</span>
      </p>
      <div className="relative">
        <div className="absolute left-5 right-5 top-5 hidden h-0.5 rounded-full bg-line sm:block" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-spring" style={{ width: `${pct}%` }} />
        </div>
        <ol className="relative flex justify-between gap-2">
          {steps.map((step, i) => {
            const done = i < current;
            const active = i === current;
            const clickable = done && onStepClick;
            return (
              <li key={step.key} className="flex flex-1 flex-col items-center text-center sm:max-w-[160px]">
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={clickable ? () => onStepClick(i) : undefined}
                  aria-current={active ? "step" : undefined}
                  aria-label={`${step.label}${done ? " (hecho)" : active ? " (actual)" : ""}`}
                  className={cn(
                    "relative flex h-10 w-10 items-center justify-center rounded-full border-2 text-sm font-bold transition-[background-color,border-color,transform] duration-base ease-spring",
                    done && "border-accent bg-accent text-on-accent",
                    active && "scale-110 border-accent-strong bg-surface text-accent-strong shadow-ring",
                    !done && !active && "border-line bg-surface text-ink-3",
                    clickable ? "cursor-pointer hover:brightness-105" : "cursor-default",
                  )}
                >
                  {done ? (
                    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="24" strokeDashoffset="24" className="animate-draw" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </button>
                <span className={cn("mt-2 hidden text-sm sm:block", active ? "font-semibold text-ink" : "text-ink-2")}>{step.label}</span>
                {step.description ? <span className="hidden text-xs text-ink-3 sm:block">{step.description}</span> : null}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}


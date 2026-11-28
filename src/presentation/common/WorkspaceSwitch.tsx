"use client";

import { useEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { Building2, HeartHandshake, type LucideIcon } from "lucide-react";
import type { Workspace } from "@/lib/navigation";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const OPTIONS: Array<{ id: Workspace; label: string; hint: string; icon: LucideIcon }> = [
  { id: "clinica", label: "Clínica", hint: "Clínica: agenda, pacientes, caja y equipo", icon: Building2 },
  { id: "crm", label: "CRM", hint: "CRM: interesados, conversaciones y contactos", icon: HeartHandshake },
];

type TipHandler = (label: string) => (e: ReactMouseEvent<HTMLElement> | ReactFocusEvent<HTMLElement>) => void;

/**
 * Interruptor Clínica · CRM del encabezado del menú lateral, junto al cambio de sede.
 * La pastilla blanca se desliza a la opción elegida y se estira un instante en el camino (como la
 * del menú); en el riel plegado va en vertical. Se maneja con flechas (es un grupo de opciones).
 */
export default function WorkspaceSwitch({
  value,
  rail,
  onChange,
  onTip,
  onTipEnd,
}: {
  value: Workspace;
  rail: boolean;
  onChange: (next: Workspace) => void;
  onTip?: TipHandler;
  onTipEnd?: () => void;
}) {
  const index = value === "crm" ? 1 : 0;
  // Al cambiar, la pastilla se estira en la dirección del viaje (y vuelve) mientras se desliza.
  const [moving, setMoving] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setMoving(true);
    const t = window.setTimeout(() => setMoving(false), 460);
    return () => window.clearTimeout(t);
  }, [value]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const next = OPTIONS[index === 0 ? 1 : 0];
    onChange(next.id);
    requestAnimationFrame(() => e.currentTarget?.querySelector<HTMLElement>(`[data-ws="${next.id}"]`)?.focus());
  };

  const offset = rail ? `translateY(${index ? "calc(100% + 4px)" : "0"})` : `translateX(${index ? "calc(100% + 4px)" : "0"})`;

  return (
    <div
      role="radiogroup"
      aria-label="Espacio de trabajo"
      onKeyDown={onKeyDown}
      className={cx(
        "relative grid gap-1 rounded-full border border-white/80 bg-white/55 p-1 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)]",
        rail ? "mx-auto w-11 grid-rows-2" : "grid-cols-2"
      )}
    >
      <span
        aria-hidden="true"
        data-moving={moving ? (rail ? "y" : "x") : undefined}
        className={cx(
          "zs-ws-pill pointer-events-none absolute rounded-full border border-white bg-white shadow-[0_6px_16px_-8px_rgba(13,27,42,.45)]",
          rail ? "inset-x-1 top-1 h-[calc(50%-6px)]" : "inset-y-1 left-1 w-[calc(50%-6px)]"
        )}
        style={{ transform: offset }}
      />
      {OPTIONS.map((o) => {
        const active = o.id === value;
        const Icon = o.icon;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            data-ws={o.id}
            aria-checked={active}
            aria-label={rail ? o.hint : undefined}
            title={rail ? undefined : o.hint}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.id)}
            onMouseEnter={rail ? onTip?.(o.hint) : undefined}
            onFocus={rail ? onTip?.(o.hint) : undefined}
            onMouseLeave={rail ? onTipEnd : undefined}
            onBlur={rail ? onTipEnd : undefined}
            className={cx(
              "group relative z-[1] flex items-center justify-center rounded-full font-semibold outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-accent/60",
              rail ? "h-9 w-9" : "h-9 gap-1.5 px-2 text-[13px]",
              active ? "text-slate-900" : "text-slate-500 hover:text-slate-900"
            )}
          >
            <Icon
              className={cx(
                "h-4 w-4 shrink-0 transition-[color,transform] duration-500 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)]",
                active ? "text-accent-strong" : "group-hover:scale-110",
                // El ícono de la opción elegida da un pequeño salto al llegar la pastilla.
                active && moving && "zs-ws-pop"
              )}
              strokeWidth={2}
            />
            {!rail ? <span className="truncate">{o.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

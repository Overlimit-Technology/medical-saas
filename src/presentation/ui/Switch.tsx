"use client";

import { cn } from "./cn";

/** Interruptor de encendido y apagado. El área que se toca mide 44 px aunque el dibujo sea más chico. */
export function Switch({ checked, onChange, label, disabled, busy, size = "md", className }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; busy?: boolean; size?: "sm" | "md"; className?: string }) {
  const big = size === "md";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full outline-none transition-colors duration-200 before:absolute before:-inset-2.5 before:content-[''] focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:opacity-50",
        big ? "h-7 w-12" : "h-[22px] w-[38px]",
        checked ? "bg-accent" : "bg-slate-300",
        className,
      )}
    >
      <span
        className={cn(
          "absolute rounded-full bg-white shadow-sm transition-transform duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)]",
          big ? "h-[22px] w-[22px]" : "h-[18px] w-[18px]",
          checked ? (big ? "translate-x-[23px]" : "translate-x-[18px]") : big ? "translate-x-[3px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}

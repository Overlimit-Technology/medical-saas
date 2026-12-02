"use client";

/**
 * Embudo de una campaña (referencia Moxen "Embudo"): una barra por paso que se llena de izquierda a
 * derecha, una tras otra, con su cifra. En el detalle muestra además cuánto pasa de un paso al otro.
 * Las barras miden contra el primer paso, así se ve dónde se pierde la gente.
 */
import type { CSSProperties } from "react";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";

export type FunnelStep = { key: string; label: string; value: number; hint?: string };

export default function Funnel({ steps, detailed = false, className }: { steps: FunnelStep[]; detailed?: boolean; className?: string }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className={cn("flex flex-col", detailed ? "gap-3" : "gap-1.5", className)} aria-label="Embudo de la campaña">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : null;
        const rate = prev ? Math.round((s.value / prev) * 100) : null;
        return (
          <li key={s.key} className="flex flex-col gap-1" title={s.hint}>
            <div className={cn("flex items-center gap-2.5", detailed ? "text-[13px]" : "text-[12px]")}>
              <span className={cn("shrink-0 text-slate-500", detailed ? "w-40" : "w-[104px]")}>{s.label}</span>
              <span className={cn("relative flex-1 overflow-hidden rounded-full bg-slate-100", detailed ? "h-2.5" : "h-1.5")}>
                <span
                  className="zs-bar-grow absolute inset-y-0 left-0 rounded-full"
                  style={
                    {
                      width: `${s.value ? Math.max(3, (s.value / max) * 100) : 0}%`,
                      backgroundColor: `rgb(var(--rd-accent) / ${1 - i * 0.14})`,
                      animationDelay: `${120 + i * 110}ms`,
                    } as CSSProperties
                  }
                />
              </span>
              <b className={cn("shrink-0 text-right font-semibold tabular-nums text-slate-900", detailed ? "w-14 text-[14px]" : "w-10")}>
                <Odometer value={s.value} />
              </b>
            </div>
            {detailed && rate !== null && prev ? (
              <span className="pl-[172px] text-[11.5px] text-slate-400">
                {rate}% de {steps[i - 1].label.toLowerCase()}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

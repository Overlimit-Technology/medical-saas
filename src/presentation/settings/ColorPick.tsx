"use client";

import { Check, Pipette } from "lucide-react";
import { cn } from "@/presentation/ui";

export const SUGGESTED_COLORS = ["#50C9D5", "#3B82F6", "#6366F1", "#8B5CF6", "#EC4899", "#EF4444", "#F59E0B", "#10B981"];

/** Elegir un color tocando: los sugeridos y, al final, cualquiera. Sin escribir códigos. */
export default function ColorPick({ value, onChange, label, colors = SUGGESTED_COLORS, size = "md" }: { value: string; onChange: (hex: string) => void; label: string; colors?: string[]; size?: "sm" | "md" }) {
  const now = value.toLowerCase();
  const other = !colors.some((c) => c.toLowerCase() === now);
  const box = size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const ring = (on: boolean) => cn("relative grid shrink-0 place-items-center rounded-full border-2 border-white outline-none transition focus-visible:ring-[3px] focus-visible:ring-accent/40", box, on ? "shadow-[0_0_0_2px_#0d1b2a]" : "shadow-[0_0_0_1px_rgba(13,27,42,.18)] hover:scale-105");
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-2.5">
      {colors.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={c.toLowerCase() === now} aria-label={`Color ${i + 1}`} onClick={() => onChange(c)} className={ring(c.toLowerCase() === now)} style={{ background: c }}>
          {c.toLowerCase() === now ? <Check className="h-[18px] w-[18px] text-white drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]" strokeWidth={3} aria-hidden /> : null}
        </button>
      ))}
      <label className={cn(ring(other), "cursor-pointer")} style={{ background: other ? value : "conic-gradient(#ef4444,#f59e0b,#10b981,#50c9d5,#6366f1,#ec4899,#ef4444)" }} title="Elegir otro color">
        <Pipette className="h-4 w-4 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,.6)]" aria-hidden />
        <input type="color" aria-label="Elegir otro color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#50c9d5"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

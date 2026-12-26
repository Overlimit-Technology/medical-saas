"use client";

/** Piezas chicas de Contactos: ciclo de vida, barra de interacción, consentimiento y selector de etiquetas. */
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, CircleHelp, Plus, Tag, X } from "lucide-react";
import { LIFECYCLE_DOT, LIFECYCLE_HINT, LIFECYCLE_LABEL, type Lifecycle } from "@/lib/crm/contacts";
import { ENGAGEMENT_TIER_LABEL, type EngagementTier } from "@/lib/crm/engagement";
import { cn } from "@/presentation/ui/cn";
import { useDismiss } from "@/presentation/ui/useDismiss";

export function LifecycleChip({ value, className }: { value: Lifecycle; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-[13px] text-slate-700", className)} title={LIFECYCLE_HINT[value]}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: LIFECYCLE_DOT[value] }} aria-hidden="true" />
      <span className="truncate">{LIFECYCLE_LABEL[value]}</span>
    </span>
  );
}

const TIER_BAR: Record<EngagementTier, string> = {
  caliente: "#e5484d",
  tibia: "#e8a020",
  fresca: "rgb(var(--rd-accent))",
  fria: "#cbd5e1",
};

/** Puntaje 0-100 con una barra fina que se llena al aparecer (la animación la da .zs-bar-grow). */
export function ScoreBar({ score, tier, compact = false }: { score: number; tier: EngagementTier; compact?: boolean }) {
  // La columna ya se llama «Interés»: aquí basta «Alto», «Medio» o «Bajo».
  const word = ENGAGEMENT_TIER_LABEL[tier].replace(/^Interés (.)/, (_, c: string) => c.toUpperCase());
  return (
    <span
      className="flex min-w-0 flex-col gap-1.5"
      title={`${score} de 100 · ${ENGAGEMENT_TIER_LABEL[tier]}. Sube con mensajes, notas, citas y eventos; baja a la mitad cada 14 días sin novedades.`}
    >
      {!compact ? <span className="truncate text-[13px] font-medium leading-none text-slate-800">{word}</span> : null}
      <span className={cn("relative h-1 overflow-hidden rounded-full bg-slate-100", compact ? "w-10" : "w-16")}>
        <span className="zs-bar-grow absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, score)}%`, backgroundColor: TIER_BAR[tier] }} />
      </span>
    </span>
  );
}

/** Consentimiento en un ícono: ✓ acepta, ✕ no acepta, ? sin respuesta. Un clic recorre los tres. */
export function ConsentToggle({ value, onChange, disabled }: { value: boolean | null; onChange: (next: boolean | null) => void; disabled?: boolean }) {
  const next = value === null ? true : value === true ? false : null;
  const label = value === true ? "Acepta recibir mensajes" : value === false ? "No quiere recibir mensajes" : "Falta preguntarle si acepta mensajes";
  const Icon = value === true ? Check : value === false ? X : CircleHelp;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(next);
      }}
      title={`${label}. Clic para cambiar.`}
      aria-label={label}
      className={cn(
        "grid h-7 w-7 place-items-center rounded-full outline-none transition-[background-color,color,transform] duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:scale-110 focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50",
        value === true ? "bg-success-soft text-success" : value === false ? "bg-danger-soft text-danger" : "text-slate-300 hover:bg-slate-100 hover:text-slate-500",
      )}
    >
      <Icon key={String(value)} className="zs-pop-item h-3.5 w-3.5" strokeWidth={2.4} />
    </button>
  );
}

export function TagChips({ tags, max = 2, onRemove }: { tags: string[]; max?: number; onRemove?: (t: string) => void }) {
  if (!tags.length) return <span className="text-xs text-slate-300">—</span>;
  const shown = tags.slice(0, max);
  return (
    <span className="flex min-w-0 items-center gap-1">
      {shown.map((t, i) => (
        <span
          key={t}
          className="zs-pop-item inline-flex max-w-[120px] items-center gap-1 truncate rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
          style={{ "--k": i } as CSSProperties}
          title={t}
        >
          <span className="truncate">{t}</span>
          {onRemove ? (
            <button type="button" onClick={() => onRemove(t)} aria-label={`Quitar etiqueta ${t}`} className="-mr-0.5 rounded-full text-slate-400 hover:text-slate-800">
              <X className="h-3 w-3" strokeWidth={2.4} />
            </button>
          ) : null}
        </span>
      ))}
      {tags.length > max ? <span className="shrink-0 text-xs text-slate-400">+{tags.length - max}</span> : null}
    </span>
  );
}

/**
 * Agregar (o quitar) una etiqueta: escribir o elegir de las que ya usa la sede.
 * `mode="remove"` lista solo las que tienen los seleccionados.
 */
export function TagPicker({
  allTags,
  mode = "add",
  label,
  onPick,
  align = "left",
  className,
}: {
  allTags: string[];
  mode?: "add" | "remove";
  label: string;
  onPick: (tag: string) => void | Promise<unknown>;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return allTags.filter((t) => !needle || t.toLowerCase().includes(needle)).slice(0, 12);
  }, [allTags, q]);
  const exact = allTags.some((t) => t.toLowerCase() === q.trim().toLowerCase());
  const pick = (t: string) => {
    const tag = t.trim();
    if (!tag) return;
    void onPick(tag);
    setQ("");
    setOpen(false);
  };
  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-slate-700 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {mode === "add" ? <Tag className="h-3.5 w-3.5" strokeWidth={2} /> : <X className="h-3.5 w-3.5" strokeWidth={2} />}
        {label}
      </button>
      {open ? (
        <div
          className={cn("zs-glass-strong zs-pop-menu absolute bottom-[calc(100%+8px)] z-40 w-[240px] rounded-2xl p-2", align === "right" ? "right-0" : "left-0")}
          style={{ "--ox": align === "right" ? "100%" : "24px", "--oy": "100%" } as CSSProperties}
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                pick(mode === "remove" ? options[0] ?? "" : q || options[0] || "");
              }
            }}
            maxLength={40}
            placeholder={mode === "add" ? "Escribe o elige una etiqueta" : "Buscar etiqueta"}
            className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] outline-none focus:border-accent"
          />
          <div className="mt-1.5 flex max-h-[180px] flex-col overflow-y-auto">
            {mode === "add" && q.trim() && !exact ? (
              <button type="button" onClick={() => pick(q)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-slate-800 hover:bg-white">
                <Plus className="h-3.5 w-3.5 text-accent-strong" strokeWidth={2.2} /> Crear «{q.trim()}»
              </button>
            ) : null}
            {options.map((t) => (
              <button key={t} type="button" onClick={() => pick(t)} className="truncate rounded-lg px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-white">
                {t}
              </button>
            ))}
            {!options.length && (mode === "remove" || !q.trim()) ? <p className="px-2 py-1.5 text-xs text-slate-400">Sin etiquetas.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

"use client";

/**
 * Piezas comunes de las pantallas del CRM (fase 3) con el diseño de Interesados: campos, etiquetas de
 * sección, pestañas del panel lateral, filtro segmentado con píldora líquida e interruptor.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/presentation/ui/cn";
import { useLiquidBox } from "@/presentation/ui/motion";

/** Sin alto ni ancho: para combinar con un tamaño propio (cn solo une clases, no las reemplaza). */
export const crmField =
  "rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-[3px] focus:ring-accent/20 disabled:opacity-60";
export const crmInput = `h-9 w-full ${crmField}`;
export const crmArea = `w-full py-2 leading-relaxed ${crmField}`;
export const crmLabel = "text-sm font-semibold text-slate-800";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-slate-600">{label}</span>
      {children}
      {hint ? <span className="text-xs text-slate-400">{hint}</span> : null}
    </label>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className={crmLabel}>{title}</p>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function PanelTabs<T extends string>({ tabs, value, onChange, label }: { tabs: Array<{ id: T; label: string }>; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="-mt-1 mb-4 flex gap-5 border-b border-slate-200/80">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative -mb-px pb-2.5 text-sm font-medium outline-none transition-colors",
            value === t.id ? "text-slate-900 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-accent" : "text-slate-500 hover:text-slate-800",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Filtro segmentado con la píldora que se desliza (como los atajos de Interesados). */
export function Segmented<T extends string>({ items, value, onChange, label }: { items: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (v: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-seg="${value}"]`);
    setMeasured(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    // En pantallas angostas la opción elegida queda a la vista.
    const box = ref.current?.parentElement;
    if (el && box && box.scrollWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
  }, [value, items]);
  const pill = useLiquidBox(measured, true);
  return (
    <div className="-my-1 max-w-full overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    <div ref={ref} role="group" aria-label={label} className="relative flex w-max items-center gap-0.5">
      {pill ? (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(13,27,42,.12)] transition-[left,width] duration-[260ms] [transition-timing-function:cubic-bezier(.22,1,.36,1)]" style={{ left: pill.left, width: pill.width }} />
      ) : null}
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          data-seg={it.id}
          aria-pressed={value === it.id}
          onClick={() => onChange(it.id)}
          className={cn("relative z-[1] inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors duration-200", value === it.id ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900")}
        >
          {it.label}
          {it.count != null ? <span className={cn("text-xs tabular-nums", value === it.id ? "text-slate-500" : "text-slate-400")}>{it.count}</span> : null}
        </button>
      ))}
    </div>
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50",
        checked ? "bg-accent" : "bg-slate-300",
      )}
    >
      <span className={cn("absolute h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)]", checked ? "translate-x-[18px]" : "translate-x-[2px]")} />
    </button>
  );
}

/** Encabezado de pantalla del CRM: título y una línea de cifras; acciones a la derecha. */
export function CrmHeader({ title, line, actions, as: Title = "h1" }: { title: string; line: ReactNode; actions?: ReactNode; as?: "h1" | "h2" }) {
  return (
    <header className="zs-in flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-slate-200/80 pb-3">
      <div className="min-w-0">
        <Title className="font-display text-[30px] font-bold leading-tight tracking-[-1px] text-slate-900 max-sm:text-[26px]">{title}</Title>
        <p className="mt-1 text-[15px] text-slate-500">{line}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[18px] border border-dashed border-slate-300/70 px-6 py-14 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-mist text-accent-strong">{icon}</span>
      <b className="font-display text-[16px] text-slate-900">{title}</b>
      <p className="max-w-md text-sm text-slate-500">{text}</p>
      {action}
    </div>
  );
}

export const cardClass =
  "group flex h-full w-full flex-col gap-3 rounded-[18px] border border-slate-200/70 bg-white p-4 text-left shadow-[0_1px_2px_rgba(13,27,42,.04)] outline-none transition-[box-shadow,border-color,transform] duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)] hover:-translate-y-px hover:border-slate-300/80 hover:shadow-[0_14px_28px_-20px_rgba(13,27,42,.45)] focus-visible:ring-2 focus-visible:ring-accent/60";

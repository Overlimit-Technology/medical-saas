"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Undo2, UserX, X, type LucideIcon } from "lucide-react";
import { cn } from "@/presentation/ui/cn";

/** Piezas del visor de imágenes. Siempre oscuro: colores fijos, sin depender del tema de la clínica. */

/** Botón principal: ícono y palabra, siempre las dos cosas. En el celular van uno sobre otro. */
export function MainButton({ icon: Icon, label, on, onClick, dot, disabled, expanded }: { icon: LucideIcon; label: string; on?: boolean; onClick: () => void; dot?: boolean; disabled?: boolean; expanded?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={expanded === undefined ? Boolean(on) : undefined}
      aria-expanded={expanded}
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-xl font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5] disabled:opacity-40",
        "min-h-[56px] min-w-[64px] flex-1 flex-col gap-1 px-1 text-xs md:min-h-[50px] md:flex-none xl:min-h-[44px] xl:flex-row xl:gap-2 xl:px-3.5 xl:text-sm",
        on ? "bg-[#50C9D5] text-[#0d1b2a]" : "text-white/85 hover:bg-white/10 hover:text-white",
      )}
    >
      <Icon className="h-5 w-5" aria-hidden strokeWidth={2} />
      {label}
      {dot ? <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#ffd666]" aria-label="Tiene contenido" /> : null}
    </button>
  );
}

/** Opción de la fila que abre cada botón principal. */
export function Option({ icon: Icon, label, on, onClick, disabled, title, mini }: { icon?: LucideIcon; label: string; on?: boolean; onClick: () => void; disabled?: boolean; title?: string; /** Solo el dibujo: para variantes de un botón que ya tiene nombre. */ mini?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? (mini ? label : undefined)}
      aria-label={mini ? label : undefined}
      aria-pressed={on}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5] disabled:opacity-40",
        on ? "bg-white font-semibold text-[#0d1b2a]" : "bg-white/10 text-white/90 hover:bg-white/20",
      )}
    >
      {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
      {mini ? null : label}
    </button>
  );
}

/** Deslizador con nombre: brillo y contraste sin hablar de «ventana» ni «nivel». */
export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-w-[150px] flex-1 items-center gap-2 text-sm text-white/85 md:max-w-[230px]">
      <span className="shrink-0">{label}</span>
      <input type="range" min={-100} max={100} step={1} value={Math.max(-100, Math.min(100, Math.round(value)))} onChange={(e) => onChange(Number(e.target.value))} className="h-8 w-full min-w-0 accent-[#50C9D5]" />
    </label>
  );
}

export type StripItem = { key: string; thumb: string | null; title: string; detail: string; on: boolean; group?: string | null };

/** Series del estudio con su miniatura: columna en el computador, franja en el celular. */
export function SeriesStrip({ items, onPick }: { items: StripItem[]; onPick: (key: string) => void }) {
  return (
    <ul className="flex gap-2 overflow-x-auto p-2 md:flex-col md:overflow-y-auto md:overflow-x-hidden md:p-3" aria-label="Series del estudio">
      {items.map((s, i) => (
        <li key={s.key} className="shrink-0">
          {s.group && s.group !== items[i - 1]?.group ? <p className="hidden px-1 pb-1.5 pt-1 text-xs font-semibold text-white/60 md:block">{s.group}</p> : null}
          <button
            type="button"
            onClick={() => onPick(s.key)}
            aria-current={s.on}
            className={cn("group flex w-[104px] items-center gap-2 rounded-xl p-1.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5] md:w-full md:flex-col md:items-stretch md:gap-1.5", s.on ? "bg-[#50C9D5]/20 ring-2 ring-[#50C9D5]" : "bg-white/5 hover:bg-white/10")}
          >
            <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-black md:h-24 md:w-full">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura en base64, no pasa por el optimizador */}
              {s.thumb ? <img src={s.thumb} alt="" className="h-full w-full object-contain" /> : <span className="absolute inset-0 grid place-items-center text-lg text-white/25" aria-hidden>◩</span>}
            </span>
            <span className="min-w-0 md:px-1 md:pb-0.5">
              <span className="block truncate text-xs font-semibold text-white">{s.title}</span>
              <span className="block truncate text-xs text-white/60">{s.detail}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Menú de «Más»: ventana junto al botón en el computador, hoja desde abajo en el celular. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <>
      <button type="button" aria-label="Cerrar" tabIndex={-1} className="absolute inset-0 z-30 cursor-default bg-black/40 md:bg-transparent" onClick={onClose} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="absolute inset-x-0 bottom-0 z-40 max-h-[82%] overflow-y-auto rounded-t-3xl bg-white p-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-[#0d1b2a] shadow-2xl outline-none md:inset-x-auto md:bottom-auto md:right-3 md:top-[68px] md:max-h-[calc(100%-84px)] md:w-[360px] md:rounded-3xl">
        <div className="flex items-center justify-between px-2 pb-1">
          <p className="font-display text-base font-semibold">{title}</p>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full hover:bg-black/5">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

export function SheetGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pb-2">
      <p className="px-2 pb-1 pt-2 text-xs font-semibold text-[#4a5b68]">{title}</p>
      {children}
    </section>
  );
}

export function SheetRow({ icon: Icon, label, detail, onClick, disabled, checked }: { icon: LucideIcon; label: string; detail?: string; onClick: () => void; disabled?: boolean; /** Con valor, se muestra como interruptor. */ checked?: boolean }) {
  return (
    <button
      type="button"
      role={checked === undefined ? undefined : "switch"}
      aria-checked={checked}
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition hover:bg-[#eef6f7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1b8590] disabled:opacity-45"
    >
      <Icon className="h-5 w-5 shrink-0 text-[#1b8590]" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {detail ? <span className="block text-xs text-[#4a5b68]">{detail}</span> : null}
      </span>
      {checked === undefined ? null : (
        <span aria-hidden className={cn("relative h-6 w-10 shrink-0 rounded-full transition", checked ? "bg-[#1b8590]" : "bg-[#c6d2da]")}>
          <span className={cn("absolute top-1 h-4 w-4 rounded-full bg-white transition-all", checked ? "left-5" : "left-1")} />
        </span>
      )}
    </button>
  );
}

/** Por qué se quita. Un toque basta: no se borra y se puede deshacer. */
const REMOVE_REASONS: Array<{ reason: string; icon: LucideIcon; detail: string }> = [
  { reason: "Es de otra persona", icon: UserX, detail: "Súbela después en la ficha que corresponde" },
  { reason: "Está repetida", icon: Copy, detail: "Queda la otra" },
  { reason: "Se subió por error", icon: Undo2, detail: "No era para la ficha" },
];
export function RemoveSheet({ busy, onPick, onClose }: { busy: boolean; onPick: (reason: string) => void; onClose: () => void }) {
  return (
    <Sheet title="¿Por qué la quitas?" onClose={onClose}>
      {REMOVE_REASONS.map((r) => (
        <SheetRow key={r.reason} icon={r.icon} label={r.reason} detail={r.detail} disabled={busy} onClick={() => onPick(r.reason)} />
      ))}
      <p className="px-2 pb-1 pt-2 text-xs text-[#4a5b68]">No se borra: queda en el historial con tu nombre y la puedes devolver con «Deshacer».</p>
    </Sheet>
  );
}

const ACTION = "inline-flex min-h-[44px] items-center justify-center rounded-full px-5 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1b8590]";

/** Pregunta corta dentro del visor (cerrar con algo sin guardar). La primera acción es la recomendada. */
export function Question({ title, text, actions }: { title: string; text: string; actions: Array<{ label: string; onClick: () => void }> }) {
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4" role="alertdialog" aria-label={title}>
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-[#0d1b2a] shadow-2xl">
        <p className="font-display text-lg font-semibold">{title}</p>
        <p className="mt-1 text-sm text-[#33444f]">{text}</p>
        <div className="mt-4 flex flex-col gap-2">
          {actions.map((a, i) => (
            <button key={a.label} type="button" autoFocus={i === 0} onClick={a.onClick} className={cn(ACTION, i === 0 ? "bg-[#50C9D5] text-[#0d1b2a] hover:brightness-95" : "border border-[#c6d2da] hover:bg-[#eef6f7]")}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Texto que piden la flecha y la nota. */
export function TextQuestion({ title, initial, onDone }: { title: string; initial: string; onDone: (text: string | null) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(value.trim() || null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onDone(null);
        }
      }}
    >
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-[#0d1b2a] shadow-2xl">
        <label className="block font-display text-lg font-semibold">
          {title}
          <input autoFocus maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} className="mt-3 h-12 w-full rounded-xl border border-[#8fa3b0] bg-white px-3 font-sans text-base font-normal outline-none focus:border-[#1b8590] focus:ring-2 focus:ring-[#50C9D5]/40" />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={cn(ACTION, "border border-[#c6d2da] hover:bg-[#eef6f7]")} onClick={() => onDone(null)}>
            Cancelar
          </button>
          <button type="submit" className={cn(ACTION, "bg-[#50C9D5] text-[#0d1b2a] hover:brightness-95")}>
            Listo
          </button>
        </div>
      </div>
    </form>
  );
}

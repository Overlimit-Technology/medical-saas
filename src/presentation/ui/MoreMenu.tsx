"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "./cn";

export type MoreItem = { label: string; description?: string; icon: LucideIcon; badge?: number; href?: string; onClick?: () => void };

/**
 * Botón que guarda lo que se usa de vez en cuando («Más», «Administrar»), para que a la vista quede lo de todos los días.
 * `count` muestra un número cuando algo de adentro necesita atención. `children` va debajo de los ítems (filtros).
 */
export function MoreMenu({ label, items, count, children, className }: { label: string; items: MoreItem[]; count?: number; children?: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [left, setLeft] = useState(0);
  // Alineado a la derecha del botón, pero siempre entero dentro de la pantalla (en celular el botón puede ir a la izquierda).
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const vw = document.documentElement.clientWidth;
      const w = Math.min(320, vw - 32);
      setLeft(Math.max(16, Math.min(r.right - w, vw - 16 - w)) - r.left);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      // Las listas de los selectores se dibujan aparte, sobre la página.
      if (!box.current?.contains(t) && !t.closest?.("[role=listbox]")) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const row = "flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-ink hover:bg-surface-2";
  return (
    <div ref={box} className={cn("relative", className)}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-2"
      >
        {label}
        {count ? <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-accent-strong px-1.5 text-[11px] font-bold tabular-nums text-white">{count}</span> : null}
        <ChevronDown className={cn("h-4 w-4 text-ink-3 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div id={id} style={{ left }} className="zs-glass-strong absolute top-12 z-40 flex max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] flex-col gap-0.5 overflow-y-auto rounded-2xl p-2">
          {items.map((it) => {
            const body = (
              <>
                <it.icon className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{it.label}</span>
                  {it.description ? <span className="block text-xs text-ink-2">{it.description}</span> : null}
                </span>
                {it.badge ? <span className="rounded-full bg-accent-soft px-2 text-xs font-semibold tabular-nums text-accent-strong">{it.badge}</span> : null}
              </>
            );
            return it.href ? (
              <Link key={it.label} href={it.href} className={row} onClick={() => setOpen(false)}>{body}</Link>
            ) : (
              <button key={it.label} type="button" className={row} onClick={() => { setOpen(false); it.onClick?.(); }}>{body}</button>
            );
          })}
          {children ? <div className="mt-1 flex flex-col gap-3 border-t border-line px-3 pb-2 pt-3">{children}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

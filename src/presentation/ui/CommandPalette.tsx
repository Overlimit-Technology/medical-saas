"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { CornerDownLeft, Search } from "lucide-react";
import { useFocusTrap } from "@/presentation/common/dialogs/useFocusTrap";
import { usePortalTarget, usePresence } from "@/presentation/common/dialogs/usePortalTarget";
import { cn, normalizeText } from "./cn";

export type CommandItem = {
  id: string;
  label: string;
  /** Grupo en que aparece: "Pantallas", "Pacientes", "Acciones"… */
  group: string;
  hint?: string;
  icon?: LucideIcon;
  /** Palabras extra para encontrarlo (RUT, sinónimos). */
  keywords?: string;
  onSelect: () => void;
};

/**
 * Buscador global (Ctrl/⌘ + K). Este componente solo dibuja y filtra; quien lo usa le pasa
 * los resultados ya filtrados por permisos y sede (sesión 3). Para búsquedas al servidor usa `onQueryChange`.
 */
export function CommandPalette({
  items,
  onQueryChange,
  placeholder = "Busca un paciente, una cita o una pantalla",
  open: controlledOpen,
  onOpenChange,
}: {
  items: CommandItem[];
  onQueryChange?: (q: string) => void;
  placeholder?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = useCallback((v: boolean) => (onOpenChange ? onOpenChange(v) : setInnerOpen(v)), [onOpenChange]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const target = usePortalTarget();
  const { mounted, visible } = usePresence(open, 160);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useFocusTrap(panelRef, mounted && open, inputRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return items;
    return items.filter((it) => normalizeText(`${it.label} ${it.hint ?? ""} ${it.keywords ?? ""}`).includes(q));
  }, [items, query]);

  const groups = useMemo(() => {
    const map = new Map<string, CommandItem[]>();
    filtered.forEach((it) => map.set(it.group, [...(map.get(it.group) ?? []), it]));
    return Array.from(map.entries());
  }, [filtered]);

  const choose = (it: CommandItem | undefined) => {
    if (!it) return;
    setOpen(false);
    it.onSelect();
  };

  if (!target || !mounted) return null;
  let index = -1;
  return createPortal(
    <div className="fixed inset-0 z-[9500] flex items-start justify-center px-4 pt-[12vh]">
      <div className={cn("absolute inset-0 bg-[rgb(var(--rd-shadow)/0.4)] backdrop-blur-[2px] transition-opacity duration-base", visible ? "opacity-100" : "opacity-0")} onMouseDown={() => setOpen(false)} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Buscar en Zensya"
        className={cn(
          "relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop transition duration-base ease-spring",
          visible ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-[0.98] opacity-0",
        )}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="h-5 w-5 shrink-0 text-ink-3" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              onQueryChange?.(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, filtered.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(filtered[active]);
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls="zs-cmdk-list"
            aria-activedescendant={filtered[active] ? `zs-cmdk-${filtered[active].id}` : undefined}
            className="h-14 w-full bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
          />
          <kbd className="hidden rounded-md border border-line px-1.5 py-0.5 text-xs text-ink-3 sm:block">Esc</kbd>
        </div>
        <ul id="zs-cmdk-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <li className="px-3 py-8 text-center text-sm text-ink-2">
              No encontramos nada con «{query}». Prueba con el RUT sin puntos ni guion.
            </li>
          ) : (
            groups.map(([group, list]) => (
              <li key={group} role="presentation">
                <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-3">{group}</p>
                <ul role="presentation">
                  {list.map((it) => {
                    index += 1;
                    const i = index;
                    const Icon = it.icon;
                    return (
                      <li
                        key={it.id}
                        id={`zs-cmdk-${it.id}`}
                        role="option"
                        aria-selected={i === active}
                        onMouseEnter={() => setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(it)}
                        className={cn("flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md px-3 text-sm", i === active ? "bg-accent-soft text-ink" : "text-ink")}
                      >
                        {Icon ? <Icon className={cn("h-4 w-4 shrink-0", i === active ? "text-accent-strong" : "text-ink-3")} aria-hidden /> : null}
                        <span className="min-w-0 flex-1 truncate">{it.label}</span>
                        {it.hint ? <span className="shrink-0 text-xs text-ink-3">{it.hint}</span> : null}
                        {i === active ? <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-accent-strong" aria-hidden /> : null}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))
          )}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-ink-3">↑ ↓ para moverte · Enter para abrir · solo ves lo de tu sede y tus permisos</p>
      </div>
    </div>,
    target,
  );
}

/** Botón visible para abrir el buscador, con el atajo escrito. */
export function SearchTrigger({ onClick, collapsed }: { onClick: () => void; collapsed?: boolean }) {
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Buscar (Ctrl + K)"
      className="flex h-11 w-full items-center gap-2.5 rounded-full border border-line bg-surface px-3.5 text-sm text-ink-3 transition-colors duration-fast hover:border-ink-3/50 hover:text-ink-2"
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden />
      {!collapsed ? (
        <>
          <span className="flex-1 text-left">Buscar…</span>
          <kbd className="rounded-md border border-line px-1.5 text-xs">{isMac ? "⌘" : "Ctrl"} K</kbd>
        </>
      ) : null}
    </button>
  );
}

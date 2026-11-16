"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/presentation/common/dialogs/useFocusTrap";
import { usePortalTarget, usePresence } from "@/presentation/common/dialogs/usePortalTarget";
import { IconButton } from "./Button";
import { cn } from "./cn";

/**
 * Panel lateral: se abre sobre la pantalla actual sin sacar a la persona de donde está
 * (detalle de una cita, cobrar, ficha rápida). En celular ocupa todo el ancho.
 * Escape o clic fuera lo cierran; el foco queda atrapado adentro mientras está abierto.
 */
export function SidePanel({
  open,
  onClose,
  title,
  description,
  footer,
  width = 480,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Botones al pie (acción principal a la derecha). */
  footer?: React.ReactNode;
  width?: number;
  children: React.ReactNode;
}) {
  const target = usePortalTarget();
  const { mounted, visible } = usePresence(open, 260);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, mounted && open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!target || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[9000]">
      <div
        className={cn("absolute inset-0 bg-[#0d1b2a]/30 backdrop-blur-[2px] transition-opacity duration-slow", visible ? "opacity-100" : "opacity-0")}
        onMouseDown={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ maxWidth: width }}
        className={cn(
          "zs-glass-strong absolute inset-y-3 right-3 flex w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-[28px] outline-none max-sm:inset-y-0 max-sm:right-0 max-sm:w-full max-sm:rounded-none",
          "transition-transform duration-slow ease-out",
          visible ? "translate-x-0" : "translate-x-[calc(100%+1rem)]",
        )}
      >
        <header className="flex items-start gap-3 border-b border-white/70 px-5 py-4">
          <div className="min-w-0 flex-1 pt-1.5">
            <h2 id={titleId} className="font-display text-lg font-bold text-ink">{title}</h2>
            {description ? <p className="mt-0.5 text-sm text-ink-2">{description}</p> : null}
          </div>
          <IconButton icon={X} label="Cerrar" onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <footer className="flex flex-col-reverse gap-2 border-t border-white/70 px-5 py-4 sm:flex-row sm:justify-end">{footer}</footer> : null}
      </div>
    </div>,
    target,
  );
}

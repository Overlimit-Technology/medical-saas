"use client";

import { useEffect, type RefObject } from "react";

/**
 * Cierra un menú o un panel flotante al hacer clic fuera o con Escape. Los clics dentro de listas
 * desplegables (que se dibujan en un portal) no cuentan como "fuera".
 */
export function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || ref.current?.contains(t) || t.closest('[role="listbox"], [role="option"], [role="combobox"], [data-dismiss-ignore]')) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

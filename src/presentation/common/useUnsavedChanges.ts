"use client";

import { useEffect, useRef } from "react";
import { useConfirm } from "@/presentation/common/dialogs";

/**
 * Aviso de cambios sin guardar en un formulario de configuración. Mientras `dirty` sea true:
 * - al cerrar o recargar la pestaña, el navegador pregunta antes de salir;
 * - al hacer clic en un enlace de la app (menú, migas, «Volver»), pregunta con el diálogo de Zensya
 *   y solo navega si la persona confirma.
 */
export function useUnsavedChanges(dirty: boolean, message = "Tienes cambios sin guardar. Si sales ahora, se pierden.") {
  const confirm = useConfirm();
  const asking = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      // Se detiene antes de que el Link de Next navegue; si confirma, se navega a mano.
      e.preventDefault();
      e.stopPropagation();
      if (asking.current) return;
      asking.current = true;
      void confirm({ title: "¿Salir sin guardar?", message, confirmLabel: "Salir sin guardar", tone: "danger" }).then((ok) => {
        asking.current = false;
        if (ok) {
          window.removeEventListener("beforeunload", onUnload);
          window.location.assign(url.href);
        }
      });
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, confirm, message]);
}

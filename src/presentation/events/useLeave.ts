"use client";

import { useRef } from "react";
import { useConfirm } from "@/presentation/common/dialogs";

/** Salir de un asistente con algo escrito pregunta antes: un clic afuera o Esc no puede botar lo escrito. */
export function useLeave(onClose: () => void, what: string) {
  const confirm = useConfirm();
  /** Se marca al cambiar algo y se limpia al abrir. */
  const touched = useRef(false);
  const asking = useRef(false);
  const leave = async () => {
    if (asking.current) return;
    if (touched.current) {
      asking.current = true;
      const yes = await confirm({ title: "¿Salir sin guardar?", message: `Se pierde lo que escribiste en ${what}.`, confirmLabel: "Salir sin guardar", cancelLabel: "Seguir aquí", tone: "danger" });
      // El mismo Esc que cierra esta pregunta también le llega al asistente: que no la abra de nuevo.
      window.setTimeout(() => {
        asking.current = false;
      }, 0);
      if (!yes) return;
    }
    onClose();
  };
  return { touched, leave };
}

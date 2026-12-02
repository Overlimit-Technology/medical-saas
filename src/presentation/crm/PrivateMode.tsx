"use client";

/**
 * Modo privado del CRM (D-185): difumina nombres, teléfonos, correos y mensajes (todo lo marcado con
 * `data-pii`) para compartir pantalla sin mostrar datos de pacientes. Al pasar el cursor se ve uno a la vez.
 * Se activa en CRM › Ajustes o con Ctrl+Alt+P; queda guardado en este navegador.
 */
import { useEffect, useState } from "react";

const KEY = "zensya.crm.privado";
const EVENT = "zensya:privado";

function apply(on: boolean) {
  document.documentElement.classList.toggle("zs-private", on);
}

export function setPrivateMode(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* sin almacenamiento: solo esta pestaña */
  }
  apply(on);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
}

export function usePrivateMode(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(document.documentElement.classList.contains("zs-private"));
    const h = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return [on, setPrivateMode];
}

/** Se monta una vez (en el menú lateral): aplica lo guardado y escucha el atajo. */
export default function PrivateModeBoot() {
  useEffect(() => {
    try {
      apply(window.localStorage.getItem(KEY) === "1");
    } catch {
      /* ignorar */
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPrivateMode(!document.documentElement.classList.contains("zs-private"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

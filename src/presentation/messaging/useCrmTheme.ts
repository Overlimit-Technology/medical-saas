"use client";

import { useCallback, useEffect, useState } from "react";

// La app no tiene un sistema de tema global (es clara). El CRM trae claro y oscuro con sus propios
// tokens: por defecto "light" para calzar con el resto; la preferencia queda en el navegador.

export type CrmTheme = "light" | "dark" | "system";

const KEY = "zensya.crm.theme";
const ORDER: CrmTheme[] = ["light", "dark", "system"];
export const THEME_LABELS: Record<CrmTheme, string> = { light: "Claro", dark: "Oscuro", system: "Sistema" };

export function useCrmTheme() {
  const [theme, setTheme] = useState<CrmTheme>("light");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (saved === "light" || saved === "dark" || saved === "system") setTheme(saved);
    } catch {
      // Sin almacenamiento disponible: se queda en claro.
    }
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<CrmTheme>).detail;
      if (next) setTheme(next);
    };
    window.addEventListener("zensya-crm-theme", onChange);
    return () => window.removeEventListener("zensya-crm-theme", onChange);
  }, []);

  const choose = useCallback((next: CrmTheme) => {
    setTheme(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // ignorar
    }
    window.dispatchEvent(new CustomEvent("zensya-crm-theme", { detail: next }));
  }, []);

  const cycle = useCallback(() => choose(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]), [choose, theme]);

  return { theme, choose, cycle };
}

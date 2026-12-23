"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AccessContext } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { SALA_OPEN } from "./salaApi";

const SalaPanel = dynamic(() => import("./SalaPanel"), { ssr: false });

const KEY = "zs-sala-abierta";
const WIDTH = 400;

/** Mantiene la sala a la derecha al cambiar de pantalla. Se abre al entrar a Sala kine y se cierra con la X. */
export default function SalaDock({ ctx }: { ctx: AccessContext | null }) {
  const pathname = usePathname() ?? "";
  const allowed = Boolean(ctx && hasPermission(ctx.role, ctx.permissions, "AGENDA", ctx.isSuperAdmin === true));
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);

  const set = useCallback((next: boolean) => {
    setOpen(next);
    try {
      if (next) sessionStorage.setItem(KEY, "1");
      else sessionStorage.removeItem(KEY);
    } catch {
      /* sin almacenamiento: solo no se recuerda al recargar */
    }
  }, []);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(KEY)) setOpen(true);
    } catch {
      /* igual que arriba */
    }
    const onOpen = (e: Event) => {
      set(true);
      setTarget((e as CustomEvent<{ appointmentId?: string }>).detail?.appointmentId ?? null);
    };
    window.addEventListener(SALA_OPEN, onOpen);
    return () => window.removeEventListener(SALA_OPEN, onOpen);
  }, [set]);

  // En el celular taparía el tablero: ahí se abre al tocar a una persona.
  useEffect(() => {
    if (pathname === "/sala-kine" && window.matchMedia("(min-width: 1024px)").matches) set(true);
  }, [pathname, set]);

  // Los paneles que se abren al lado (una cita, un cobro) se corren para no tapar la sala.
  const shown = open && allowed;
  useEffect(() => {
    if (!shown) return;
    document.documentElement.style.setProperty("--zs-dock", `${WIDTH + 12}px`);
    return () => void document.documentElement.style.removeProperty("--zs-dock");
  }, [shown]);

  const clearTarget = useCallback(() => setTarget(null), []);
  if (!shown) return null;
  return (
    <div style={{ "--sala-w": `${WIDTH}px` } as React.CSSProperties} className="overflow-hidden border-line max-lg:fixed max-lg:inset-0 max-lg:z-[8000] lg:my-3 lg:mr-3 lg:w-[var(--sala-w)] lg:shrink-0 lg:rounded-[28px] lg:border lg:shadow-sm">
      <SalaPanel target={target} onTarget={clearTarget} onHide={() => set(false)} />
    </div>
  );
}

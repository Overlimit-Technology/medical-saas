"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

function Watch({ onOpen }: { onOpen: () => void }) {
  const asked = useSearchParams()?.get("nuevo") === "1";
  const pathname = usePathname() ?? "";
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (!asked) return;
    open.current();
    // Se limpia para que al recargar no se abra otra vez y el mismo acceso vuelva a funcionar.
    window.history.replaceState(null, "", pathname);
  }, [asked, pathname]);
  return null;
}

/** Abre el formulario de la pantalla cuando se llega con `?nuevo=1` (accesos «Agendar una cita», «Nuevo cobro»…). */
export default function OpenFromLink({ onOpen }: { onOpen: () => void }) {
  return (
    <Suspense fallback={null}>
      <Watch onOpen={onOpen} />
    </Suspense>
  );
}

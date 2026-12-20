"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type Banner = { readOnly: boolean; amount: number; daysOverdue: number; lockInDays: number };

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

/** 3.5 · Aviso en todas las pantallas cuando la suscripción tiene un pago atrasado o la cuenta está en solo lectura. */
export default function BillingBanner() {
  const [state, setState] = useState<{ banner: Banner | null; isAdmin: boolean } | null>(null);
  const pathname = usePathname();
  useEffect(() => {
    let alive = true;
    fetch("/api/billing/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j?.ok && setState({ banner: j.banner, isAdmin: j.isAdmin }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pathname]);
  const b = state?.banner;
  if (!b) return null;
  const how = state?.isAdmin ? (
    <a href="/configuracion/plan" className="font-semibold underline">
      Pagar ahora
    </a>
  ) : (
    <span>Avísale a la administración de la clínica.</span>
  );
  return (
    <div role="alert" className={`mx-3 mt-3 rounded-2xl px-4 py-2.5 text-[13.5px] ${b.readOnly ? "bg-rose-600 text-white" : "bg-amber-100 text-amber-950"}`}>
      {b.readOnly ? (
        <>
          <b>Cuenta en solo lectura.</b> La suscripción tiene {clp(b.amount)} atrasados. Puedes ver todo, incluidas las fichas, pero no crear citas, cobros ni fichas. Al pagar se reactiva sola. {how}
        </>
      ) : (
        <>
          <b>Pago pendiente de la suscripción:</b> {clp(b.amount)}
          {b.daysOverdue > 0 ? ` con ${b.daysOverdue} día${b.daysOverdue === 1 ? "" : "s"} de atraso` : " vence hoy"}.
          {b.lockInDays > 0 && b.daysOverdue > 0 ? ` En ${b.lockInDays} día${b.lockInDays === 1 ? "" : "s"} la cuenta pasa a solo lectura.` : ""} {how}
        </>
      )}
    </div>
  );
}

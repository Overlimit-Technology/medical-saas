"use client";

import { Hourglass } from "lucide-react";
import { optionsOf } from "@/lib/reception/widgets";
import { useReceptionData } from "./useReceptionData";
import WaitingWidget from "./widgets/WaitingWidget";
import { ReceptionContext } from "./widgets/shared";

/**
 * Sala de espera del Profesional: sus pacientes que ya llegaron, en vivo, con "Llamar paciente"
 * y "En atención". Suena cuando recepción marca una llegada. No se muestra si no hay nadie.
 */
export default function DoctorWaitingRoom() {
  const reception = useReceptionData();
  const waiting = (reception.data?.appointments ?? []).filter((a) => a.arrivedAt && (a.stage === "WAITING" || a.stage === "CALLED" || a.stage === "IN_ATTENTION"));
  return (
    <ReceptionContext.Provider value={reception}>
      {/* El widget queda montado aunque no haya nadie, para que suene cuando llegue el primero. */}
      <section aria-label="Sala de espera" className={waiting.length ? "zs-glass flex max-h-[420px] flex-col rounded-[var(--radius-card)] p-4" : "hidden"}>
        <header className="mb-3 flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-[#50c9d5]/25 to-[#84d9e1]/25 text-[#17656c]"><Hourglass className="h-4 w-4" strokeWidth={1.9} /></span>
          <h2 className="font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">Tus pacientes en sala de espera</h2>
        </header>
        <WaitingWidget options={{ ...optionsOf("waiting", {}), sound: true }} />
      </section>
    </ReceptionContext.Provider>
  );
}

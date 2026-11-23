"use client";

import type { ConsultationStageMeta } from "../consultation.constants";
import { ui } from "../consultation.ui";

type Props = {
  stage: ConsultationStageMeta;
  /** Contenido a la derecha del título: contadores, atajos de la etapa. */
  aside?: React.ReactNode;
  /**
   * true (por defecto): el contenido va dentro de una tarjeta blanca. false: el contenido ya trae sus
   * propias tarjetas (bloques de la especialidad, recepción, cierre).
   */
  surface?: boolean;
  children: React.ReactNode;
};

/** Título de la etapa: nombre y para qué sirve, sin íconos ni tarjeta extra. */
export default function StagePanel({ stage, aside, surface = true, children }: Props) {
  return (
    <section key={stage.key} className="animate-stage-in">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[22px] font-bold leading-tight tracking-[-0.5px] text-[#0d1b2a]">{stage.label}</h2>
          <p className="mt-1 text-[14px] text-[#4a5c6d]">{stage.caption}</p>
        </div>
        {aside}
      </div>
      {surface ? <div className={ui.card}>{children}</div> : children}
    </section>
  );
}

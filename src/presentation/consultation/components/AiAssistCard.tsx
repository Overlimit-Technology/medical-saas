"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { Button } from "@/presentation/ui";
import { ui } from "../consultation.ui";
import SectionField from "./SectionField";

type Props = {
  appointmentId: string;
  value: string;
  readOnly: boolean;
  onSectionChange: (key: ConsultationSectionKey, value: string) => void;
};

/**
 * Asistente IA de la ficha. Solo aparece si la sede lo activo en Configuracion. El dictado se guarda
 * cifrado como el resto de la atencion y nunca se imprime.
 */
export default function AiAssistCard({ appointmentId, value, readOnly, onSectionChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const propose = async () => {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/consultations/${appointmentId}/ai-note`, { method: "POST" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setMessage(body?.error ?? (res?.ok ? null : "No se pudo contactar a la IA."));
    setBusy(false);
  };

  return (
    <section className={ui.card} aria-labelledby="visit-ai">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="visit-ai" className={ui.cardTitle}>Escribir con ayuda de la IA</h2>
          <p className={ui.cardHint}>Pega lo conversado y propone la nota. Tú la revisas y firmas.</p>
        </div>
        <Button variant="secondary" size="sm" icon={Sparkles} loading={busy} disabled={readOnly || !value.trim()} onClick={() => void propose()}>Proponer la nota</Button>
      </div>
      <SectionField sectionKey="aiNotes" value={value} readOnly={readOnly} hideLabel onChange={onSectionChange} />
      {message ? <p role="status" className="mt-2 text-[13.5px] text-[#4a5c6d]">{message}</p> : null}
    </section>
  );
}

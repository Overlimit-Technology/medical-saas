"use client";

import { useState } from "react";
import { Loader2, Mic, Sparkles } from "lucide-react";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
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
    <section className="mb-6 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
          <Sparkles size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800">Asistente IA</p>
          <p className="text-xs text-slate-500">Dicta o pega lo conversado y la IA propone la nota. Tu revisas y firmas.</p>
        </div>
        <button type="button" disabled title="Proximamente" className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-400">
          <Mic size={13} /> Grabar sesion
        </button>
        <button
          type="button"
          disabled={readOnly || busy || !value.trim()}
          onClick={() => void propose()}
          className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:-translate-y-px disabled:translate-y-0 disabled:bg-slate-300"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Proponer nota
        </button>
      </div>
      <SectionField sectionKey="aiNotes" value={value} readOnly={readOnly} onChange={onSectionChange} />
      {message && <p className="mt-2 rounded-xl bg-white px-3 py-2 text-xs text-violet-800 ring-1 ring-violet-200">{message}</p>}
    </section>
  );
}

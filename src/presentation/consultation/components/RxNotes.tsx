"use client";

import { useMemo } from "react";
import { TriangleAlert } from "lucide-react";
import type { ConsultationPrescription } from "@/domain/consultations/entities/Consultation";
import { handwrittenRx } from "@/lib/clinical/attentionCopy";
import { allergyMentions } from "@/lib/prescriptions/recognize";
import { btnClass } from "@/presentation/ui/zs";

/** Las indicaciones nombran un medicamento al que tiene alergia. Avisa y no bloquea: puede ser «no tomar ibuprofeno». */
export function AllergyMentions({ text, allergies, what = "Las indicaciones nombran" }: { text: string | undefined; allergies: string; what?: string }) {
  const found = useMemo(() => allergyMentions(text ?? "", allergies), [text, allergies]);
  if (!found.length) return null;
  return (
    <div role="status" className="mt-2 flex items-start gap-2 rounded-xl border border-[#e5484d]/40 bg-[#fde4e4] px-3.5 py-2.5 text-[13.5px] text-[#0d1b2a]">
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[#b91c1c]" aria-hidden />
      <div>
        {found.map((w) => (
          <p key={w.item}>
            {what} <b>{w.item}</b>. {w.reason}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * Receta que quedó escrita a mano antes de que hubiera un solo lugar para recetar. Se puede dejar, pero sale en el
 * documento como «sin revisión de alergias».
 */
export function HandwrittenRx({ section, issued, readOnly, onClear }: { section: string | undefined; issued: ConsultationPrescription[]; readOnly: boolean; onClear: () => void }) {
  const text = handwrittenRx(section, issued.map((p) => p.text));
  if (!text) return null;
  return (
    <div className="mb-3 rounded-2xl border border-[#e8a020]/50 bg-[#fcefd6] px-4 py-3 text-[14px] text-[#0d1b2a]">
      <p className="font-semibold">Hay una receta escrita a mano, sin revisión de alergias</p>
      <p className="mt-1 whitespace-pre-line">{text}</p>
      <p className="mt-1.5 text-[13px] text-[#4a5c6d]">Hazla con «Recetar» para que se revise y salga con tu firma. Si la dejas, el documento dirá que nadie la revisó.</p>
      {!readOnly ? (
        <button type="button" onClick={onClear} className={`${btnClass("quiet", "sm")} mt-2`}>
          Quitarla
        </button>
      ) : null}
    </div>
  );
}

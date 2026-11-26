"use client";

import { useEffect, useRef } from "react";
import type { ConsultationDraft } from "@/domain/consultations/entities/Consultation";
import { NOTE_FORMATS, NOTE_HINTS, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import type { ConsultationStageMeta } from "../consultation.constants";
import { ui } from "../consultation.ui";
import StagePanel from "./StagePanel";

type Props = {
  stage: ConsultationStageMeta;
  type: AttentionTypeDef;
  draft: ConsultationDraft;
  readOnly: boolean;
  onBlockChange: (id: string, value: string) => void;
};

function NoteArea({ id, label, hint, value, readOnly, onChange }: { id: string; label: string; hint: string; value: string; readOnly: boolean; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.max(node.scrollHeight, 96)}px`;
  }, [value]);
  return (
    <div className="min-w-0">
      <label htmlFor={`note-${id}`} className={`mb-1 block ${ui.label}`}>
        {label}
      </label>
      <p className={`${ui.help} mb-2`}>{hint}</p>
      <textarea id={`note-${id}`} ref={ref} rows={3} value={value} disabled={readOnly} onChange={(e) => onChange(e.target.value)} className={`${ui.textarea} overflow-hidden`} />
    </div>
  );
}

/** Nota de evolución en el formato del tipo de atención: SOAP, DAP, BIRP o texto libre. En dos columnas. */
export default function StageNote({ stage, type, draft, readOnly, onBlockChange }: Props) {
  const format = NOTE_FORMATS[type.noteFormat];
  return (
    <StagePanel
      stage={stage}
      aside={<span className="rounded-full bg-accent-soft px-3 py-1 text-[12.5px] font-semibold text-accent-deep">{format.label}</span>}
    >
      <div className={`grid gap-x-6 gap-y-6 ${format.fields.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {format.fields.map((field) => (
          <NoteArea
            key={field.id}
            id={field.id}
            label={field.label}
            hint={NOTE_HINTS[type.specialty]?.[field.id] ?? field.placeholder}
            value={draft.blocks?.[field.id] ?? ""}
            readOnly={readOnly}
            onChange={(v) => onBlockChange(field.id, v)}
          />
        ))}
      </div>
    </StagePanel>
  );
}

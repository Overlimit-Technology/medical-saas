"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_SECTIONS } from "@/domain/consultations/entities/ConsultationCodes";
import { ui } from "../consultation.ui";

/** Área de texto que crece con lo escrito: nunca se escribe dentro de una ventana de tres líneas. */
export function GrowArea({ value, rows = 2, className = ui.textarea, ...rest }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value"> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const fit = () => {
      const node = ref.current;
      if (!node) return;
      node.style.height = "auto";
      node.style.height = `${node.scrollHeight + 2}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value]);
  return <textarea ref={ref} rows={rows} value={value} className={`${className} overflow-hidden`} {...rest} />;
}

/** Frases de un toque. Con el campo ya escrito aparecen solo mientras se está en él, para no llenar la pantalla. */
export function QuickPhrases({ phrases, value, onChange }: { phrases: string[] | undefined; value: string; onChange: (value: string) => void }) {
  const left = (phrases ?? []).filter((p) => !value.toLowerCase().includes(p.toLowerCase()));
  if (!left.length) return null;
  const text = value.trim();
  return (
    <div className={`mt-2 flex-wrap gap-1.5 ${text ? "hidden group-focus-within:flex" : "flex"}`}>
      {left.map((phrase) => (
        // El clic no saca del campo: se pueden tocar varias seguidas.
        <button key={phrase} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange(text ? `${text}${/[.,;:]$/.test(text) ? " " : ". "}${phrase}` : phrase)} className={ui.quick}>
          <Plus size={12} aria-hidden /> {phrase}
        </button>
      ))}
    </div>
  );
}

type Props = {
  sectionKey: ConsultationSectionKey;
  value: string;
  readOnly: boolean;
  /** Cómo se llama en pantalla. Sin él, el nombre que sale en el documento. */
  label?: string;
  /** La tarjeta ya lleva el nombre: se lee solo con lector de pantalla. */
  hideLabel?: boolean;
  rows?: number;
  phrases?: string[];
  placeholder?: string;
  maxLength?: number;
  onChange: (key: ConsultationSectionKey, value: string) => void;
};

/** Un campo de texto de la consulta. */
export default function SectionField({ sectionKey, value, readOnly, label, hideLabel, rows, phrases, placeholder, maxLength, onChange }: Props) {
  const meta = CONSULTATION_SECTIONS[sectionKey];
  const id = `section-${sectionKey}`;
  return (
    <div className="group min-w-0">
      <label htmlFor={id} className={hideLabel ? "sr-only" : `mb-1.5 block ${ui.label}`}>
        {label ?? meta.label}
      </label>
      <GrowArea id={id} value={value} rows={rows} maxLength={maxLength} disabled={readOnly} placeholder={placeholder ?? meta.placeholder} onChange={(e) => onChange(sectionKey, e.target.value)} />
      {readOnly ? null : <QuickPhrases phrases={phrases} value={value} onChange={(v) => onChange(sectionKey, v)} />}
    </div>
  );
}

/** Algo que se usa de vez en cuando: queda como «+ Nombre» hasta que se toca o ya tiene algo escrito. */
export function Optional({ label, filled, readOnly, children }: { label: string; filled: boolean; readOnly: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(filled);
  const box = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!open || !asked.current) return;
    asked.current = false;
    box.current?.querySelector<HTMLElement>("textarea,input")?.focus();
  }, [open]);
  if (!open && !filled) {
    if (readOnly) return null;
    return (
      <button type="button" onClick={() => { asked.current = true; setOpen(true); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium text-accent-deep transition-colors hover:bg-accent-mist">
        <Plus size={14} aria-hidden /> {label}
      </button>
    );
  }
  return <div ref={box} className="basis-full">{children}</div>;
}

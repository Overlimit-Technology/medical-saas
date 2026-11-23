"use client";

import { useEffect, useRef } from "react";
import { History, Lock } from "lucide-react";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_SECTIONS } from "@/domain/consultations/entities/ConsultationCodes";
import { ui } from "../consultation.ui";

type Props = {
  sectionKey: ConsultationSectionKey;
  value: string;
  readOnly: boolean;
  /** El texto viene arrastrado de una consulta anterior y aun no se edita. */
  inherited?: boolean;
  /** Frases de un toque para no escribir lo mismo cada vez. */
  quickPhrases?: string[];
  /** Reemplaza el texto de ayuda del campo (por ejemplo, segun la especialidad). */
  placeholder?: string;
  onChange: (key: ConsultationSectionKey, value: string) => void;
};

/**
 * Campo narrativo de la consulta. Crece con el texto para que el profesional
 * nunca escriba dentro de una ventana de tres lineas.
 */
export default function SectionField({
  sectionKey,
  value,
  readOnly,
  inherited = false,
  quickPhrases,
  placeholder,
  onChange,
}: Props) {
  const meta = CONSULTATION_SECTIONS[sectionKey];
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isSingleLine = meta.rows === 1;

  useEffect(() => {
    const node = textareaRef.current;
    if (!node || isSingleLine) return;

    node.style.height = "auto";
    node.style.height = `${Math.max(node.scrollHeight, Math.min(meta.rows, 4) * 24 + 20)}px`;
  }, [value, meta.rows, isSingleLine]);

  const appendPhrase = (phrase: string) => {
    const separator = value.trim() ? (value.trim().endsWith(".") ? " " : ". ") : "";
    onChange(sectionKey, `${value.trim()}${separator}${phrase}`);
  };

  const fieldClassName = isSingleLine ? ui.input : ui.textarea;

  return (
    <div className="group">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <label
          htmlFor={`section-${sectionKey}`}
          className={ui.label}
        >
          {meta.label}
        </label>

        {meta.isPrivate && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#e8edf1] px-2 py-0.5 text-[11.5px] font-medium text-[#34465a]">
            <Lock size={11} /> Interna
          </span>
        )}

        {inherited && (
          <span className="animate-pop-in inline-flex items-center gap-1 rounded-full bg-[#fcefd6] px-2 py-0.5 text-[11.5px] font-medium text-[#8a5a0b]">
            <History size={11} /> De la consulta anterior
          </span>
        )}

        {value.trim() && (
          <span className="ml-auto text-[11.5px] tabular-nums text-[#8c9aa8]">
            {value.trim().length}
          </span>
        )}
      </div>

      <p className={`${ui.help} -mt-0.5 mb-2`}>{meta.hint}</p>

      {isSingleLine ? (
        <input
          id={`section-${sectionKey}`}
          type="text"
          value={value}
          disabled={readOnly}
          placeholder={placeholder ?? meta.placeholder}
          onChange={(event) => onChange(sectionKey, event.target.value)}
          className={fieldClassName}
        />
      ) : (
        <textarea
          id={`section-${sectionKey}`}
          ref={textareaRef}
          value={value}
          rows={meta.rows}
          disabled={readOnly}
          placeholder={placeholder ?? meta.placeholder}
          onChange={(event) => onChange(sectionKey, event.target.value)}
          className={`${fieldClassName} overflow-hidden`}
        />
      )}

      {quickPhrases && quickPhrases.length > 0 && !readOnly && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {quickPhrases.map((phrase) => (
            <button
              key={phrase}
              type="button"
              onClick={() => appendPhrase(phrase)}
              className={ui.quick}
            >
              + {phrase}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

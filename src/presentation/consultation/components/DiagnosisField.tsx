"use client";

import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { searchDiagnoses, type Diagnosis } from "@/lib/clinical/cie10";
import { ui } from "../consultation.ui";
import { GrowArea } from "./SectionField";

type Props = {
  text: string;
  /** Códigos CIE-10 separados por punto y coma. */
  code: string;
  readOnly: boolean;
  /** Los que más repite este profesional. */
  used: Array<{ text: string; code: string }>;
  onChange: (text: string, code: string) => void;
};

const codesOf = (code: string) => code.split(/[;,\s]+/).filter(Boolean);
/** Se pueden anotar varios, uno por línea o separados por punto y coma: se busca lo último que se escribe. */
const lastPart = (text: string) => /[^;\n]*$/.exec(text)![0];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Diagnóstico: se escribe libre y, si calza con uno conocido, se elige y trae su código. */
export default function DiagnosisField({ text, code, readOnly, used, onChange }: Props) {
  const id = "section-diagnosis";
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [typing, setTyping] = useState(false);
  const part = lastPart(text);
  const options = useMemo(() => (open ? searchDiagnoses(part, used).filter((d) => !same(d.name, part)) : []), [open, part, used]);
  const codes = codesOf(code);

  const pick = (d: Diagnosis) => {
    const lead = /^\s*/.exec(part)![0];
    onChange(`${text.slice(0, text.length - part.length)}${lead}${d.name}`, d.code && !codes.includes(d.code) ? [...codes, d.code].join("; ") : code);
    setOpen(false);
    setActive(-1);
    document.getElementById(id)?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!options.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length + (i < 0 ? 0 : -1))) % options.length);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div>
      <div className="relative">
        <label htmlFor={id} className="sr-only">Diagnóstico</label>
        <GrowArea
          id={id}
          rows={1}
          value={text}
          disabled={readOnly}
          autoComplete="off"
          placeholder="Escribe las primeras letras: lumbago, hipertensión…"
          aria-autocomplete="list"
          aria-controls={options.length ? listId : undefined}
          aria-activedescendant={active >= 0 && options[active] ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            // Sin diagnóstico no queda un código suelto.
            onChange(e.target.value, e.target.value.trim() ? code : "");
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        />
        {options.length ? (
          <ul id={listId} role="listbox" aria-label="Diagnósticos que calzan" className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-[#c3ced6] bg-[#ffffff] py-1 shadow-[0_16px_32px_-16px_rgba(13,27,42,0.35)]">
            {options.map((d, i) => (
              <li
                key={`${d.code}-${d.name}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // Antes de perder el foco, para que el clic alcance a elegir.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(d);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 px-3.5 py-1.5 text-[14.5px] text-[#0d1b2a] ${i === active ? "bg-accent-mist" : ""}`}
              >
                {d.name}
                {d.code ? <span className="shrink-0 text-[12.5px] tabular-nums text-[#4a5c6d]">{d.code}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {!text.trim() && !readOnly && used.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {used.slice(0, 5).map((d) => (
            <button key={d.text} type="button" onClick={() => pick({ code: d.code, name: d.text })} className={ui.quick}>
              <Plus size={12} aria-hidden /> {d.text}
            </button>
          ))}
        </div>
      ) : null}

      {text.trim() ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-[#4a5c6d]">
          {codes.length ? <span>Código CIE-10</span> : null}
          {codes.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[#e8edf1] py-0.5 pl-2.5 pr-1 font-semibold tabular-nums text-[#0d1b2a]">
              {c}
              {readOnly ? <span className="w-1" /> : (
                <button type="button" aria-label={`Quitar ${c}`} onClick={() => onChange(text, codes.filter((x) => x !== c).join("; "))} className="grid h-5 w-5 place-items-center rounded-full hover:bg-[#c3ced6]">
                  <X size={12} aria-hidden />
                </button>
              )}
            </span>
          ))}
          {readOnly ? null : typing ? (
            <input
              autoFocus
              aria-label="Código CIE-10"
              placeholder="M54.5"
              maxLength={8}
              className="h-8 w-24 rounded-full border border-[#c3ced6] bg-white px-3 text-[13px] uppercase text-[#0d1b2a] focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/20"
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const next = e.target.value.trim().toUpperCase();
                if (next && !codes.includes(next)) onChange(text, [...codes, next].join("; "));
                setTyping(false);
              }}
            />
          ) : (
            <button type="button" onClick={() => setTyping(true)} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 font-medium text-accent-deep hover:bg-accent-mist">
              <Plus size={12} aria-hidden /> {codes.length ? "Otro código" : "Agregar código CIE-10"}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

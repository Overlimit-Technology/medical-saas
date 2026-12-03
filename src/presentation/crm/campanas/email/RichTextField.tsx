"use client";

/**
 * Texto con botones de formato: negrita, cursiva, enlace y variables. Lo que se escribe queda como
 * **negrita**, *cursiva*, [texto](https://enlace), {{nombre}} o {{clinica}}, igual que antes; solo cambia
 * que no hay que recordar la sintaxis. Los botones no roban el foco, así la selección se mantiene.
 */
import { useRef, type ReactNode } from "react";
import { Bold, Italic, Link2 } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { crmArea } from "../../ui";

const VARIABLES = ["{{nombre}}", "{{clinica}}"];

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[12.5px] font-semibold text-slate-700 transition hover:border-accent hover:text-accent-strong"
    >
      {children}
    </button>
  );
}

export function RichTextField({ value, onChange, maxLength, className }: { value: string; onChange: (v: string) => void; maxLength?: number; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function replaceRange(start: number, end: number, text: string, selectStart: number, selectEnd: number) {
    const next = value.slice(0, start) + text + value.slice(end);
    if (maxLength && next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selectStart, selectEnd);
    });
  }

  function selection() {
    const el = ref.current;
    return { start: el?.selectionStart ?? value.length, end: el?.selectionEnd ?? value.length };
  }

  /** Envuelve lo seleccionado (o un texto de ejemplo) con marcas de formato. */
  function wrap(before: string, after: string, placeholder: string) {
    const { start, end } = selection();
    const inner = value.slice(start, end) || placeholder;
    replaceRange(start, end, `${before}${inner}${after}`, start + before.length, start + before.length + inner.length);
  }

  /** Inserta una variable en la posición del cursor. */
  function insert(token: string) {
    const { start, end } = selection();
    replaceRange(start, end, token, start + token.length, start + token.length);
  }

  return (
    <div className="flex flex-col gap-2">
      <div role="toolbar" aria-label="Formato del texto" className="flex flex-wrap items-center gap-1.5">
        <ToolButton label="Negrita" onClick={() => wrap("**", "**", "texto")}>
          <Bold className="h-3.5 w-3.5" strokeWidth={2.2} /> Negrita
        </ToolButton>
        <ToolButton label="Cursiva" onClick={() => wrap("*", "*", "texto")}>
          <Italic className="h-3.5 w-3.5" strokeWidth={2.2} /> Cursiva
        </ToolButton>
        <ToolButton label="Enlace" onClick={() => wrap("[", "](https://)", "texto")}>
          <Link2 className="h-3.5 w-3.5" strokeWidth={2} /> Enlace
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
        {VARIABLES.map((token) => (
          <ToolButton key={token} label={`Insertar ${token}`} onClick={() => insert(token)}>
            <span className="font-mono text-[12px]">{token}</span>
          </ToolButton>
        ))}
      </div>
      <textarea ref={ref} className={cn(crmArea, className)} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

"use client";

/**
 * Texto con barra de formato: negrita, cursiva, enlace (con un mini formulario de texto y dirección),
 * menú de variables y vista previa con datos de ejemplo. Lo escrito queda como **negrita**, *cursiva*,
 * [texto](https://enlace) y {{variable}}, igual que antes; solo cambia que no hay que recordar la
 * sintaxis. Los botones no roban el foco, así la selección del texto se mantiene.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bold, Braces, Eye, EyeOff, Italic, Link2 } from "lucide-react";
import { EMAIL_VARIABLES, renderBlock, safeUrl, stylesSchema } from "@/lib/crm/emailDesign";
import { cn } from "@/presentation/ui/cn";
import { crmArea, crmInput } from "../../ui";

function ToolButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[12.5px] font-semibold transition hover:border-accent hover:text-accent-strong",
        active ? "border-accent bg-accent/10 text-accent-strong" : "border-slate-200 bg-white text-slate-700"
      )}
    >
      {children}
    </button>
  );
}

const SAMPLE = { clinicName: EMAIL_VARIABLES.find((v) => v.token === "{{clinica}}")!.sample, name: "María José Pérez" };
const STYLES = stylesSchema.parse({});

export function RichTextField({ value, onChange, maxLength, className }: { value: string; onChange: (v: string) => void; maxLength?: number; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<null | "link" | "vars">(null);
  const [preview, setPreview] = useState(false);
  const [link, setLink] = useState({ text: "", url: "https://", start: 0, end: 0 });
  const box = useRef<HTMLDivElement>(null);

  // Cierra el menú abierto al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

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

  /** Inserta un texto en la posición del cursor (o en lugar de lo seleccionado). */
  function insert(token: string) {
    const { start, end } = selection();
    replaceRange(start, end, token, start + token.length, start + token.length);
  }

  function openLink() {
    const { start, end } = selection();
    setLink({ text: value.slice(start, end), url: "https://", start, end });
    setMenu((m) => (m === "link" ? null : "link"));
  }

  const linkUrl = safeUrl(link.url);
  function applyLink() {
    if (!linkUrl) return;
    const label = (link.text.trim() || linkUrl).replace(/[[\]]/g, "");
    const md = `[${label}](${linkUrl})`;
    replaceRange(link.start, link.end, md, link.start + md.length, link.start + md.length);
    setMenu(null);
  }

  const html = useMemo(() => (preview ? renderBlock({ id: "preview", type: "text", text: value, align: "left" }, SAMPLE, STYLES) : ""), [preview, value]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={box} role="toolbar" aria-label="Formato del texto" className="relative flex flex-wrap items-center gap-1.5">
        <ToolButton label="Negrita" onClick={() => wrap("**", "**", "texto")}>
          <Bold className="h-3.5 w-3.5" strokeWidth={2.2} /> Negrita
        </ToolButton>
        <ToolButton label="Cursiva" onClick={() => wrap("*", "*", "texto")}>
          <Italic className="h-3.5 w-3.5" strokeWidth={2.2} /> Cursiva
        </ToolButton>
        <ToolButton label="Enlace" active={menu === "link"} onClick={openLink}>
          <Link2 className="h-3.5 w-3.5" strokeWidth={2} /> Enlace
        </ToolButton>
        <ToolButton label="Variables" active={menu === "vars"} onClick={() => setMenu((m) => (m === "vars" ? null : "vars"))}>
          <Braces className="h-3.5 w-3.5" strokeWidth={2} /> Variables
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
        <ToolButton label={preview ? "Volver a editar" : "Vista previa con datos de ejemplo"} active={preview} onClick={() => setPreview((v) => !v)}>
          {preview ? <EyeOff className="h-3.5 w-3.5" strokeWidth={2} /> : <Eye className="h-3.5 w-3.5" strokeWidth={2} />} {preview ? "Editar" : "Vista previa"}
        </ToolButton>

        {menu === "link" ? (
          <div className="zs-in absolute left-0 top-10 z-20 w-[min(320px,100%)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                applyLink();
              }}
            >
              <label className="text-[11.5px] font-semibold text-slate-600">
                Texto que se ve
                <input className={cn(crmInput, "mt-1")} value={link.text} maxLength={120} placeholder="Ej.: Agenda tu hora" onChange={(e) => setLink((l) => ({ ...l, text: e.target.value }))} />
              </label>
              <label className="text-[11.5px] font-semibold text-slate-600">
                Dirección
                <input
                  className={cn(crmInput, "mt-1")}
                  value={link.url}
                  maxLength={1000}
                  inputMode="url"
                  autoFocus
                  placeholder="https://"
                  onChange={(e) => setLink((l) => ({ ...l, url: e.target.value }))}
                />
              </label>
              {link.url.length > 8 && !linkUrl ? <p className="text-[11.5px] text-red-600">Usa una dirección que empiece con https://, mailto: o tel:.</p> : null}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setMenu(null)} className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100">
                  Cancelar
                </button>
                <button type="submit" disabled={!linkUrl} className="rounded-full bg-accent px-3.5 py-1.5 text-[12.5px] font-bold text-ink disabled:opacity-50">
                  Insertar enlace
                </button>
              </div>
            </form>
          </div>
        ) : null}

        {menu === "vars" ? (
          <div role="menu" className="zs-in absolute left-0 top-10 z-20 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
            {EMAIL_VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                role="menuitem"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  insert(v.token);
                  setMenu(null);
                }}
                className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-50"
              >
                <span className="font-mono text-[12.5px] text-slate-900">{v.token}</span>
                <span className="text-[11.5px] text-slate-500">
                  {v.hint} · ej.: {v.sample}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {preview ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Así lo lee {SAMPLE.name.split(" ")[0]} (datos de ejemplo)</p>
          {/* renderBlock escapa todo el texto y solo deja enlaces http(s), mailto y tel. */}
          <div className="text-[14px]" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <textarea ref={ref} className={cn(crmArea, className)} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

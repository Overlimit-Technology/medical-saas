"use client";

/**
 * Texto con barra de formato: negrita, cursiva, enlace (con un mini formulario de texto y dirección),
 * menú de variables y vista previa con datos de ejemplo. Las variables se ven como etiquetas con fondo
 * («Nombre del paciente»); lo guardado sigue siendo **negrita**, *cursiva*, [texto](https://enlace) y
 * {{variable}}. Los botones no roban el foco, así la selección del texto se mantiene.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bold, Braces, Eye, EyeOff, Italic, Link2 } from "lucide-react";
import { renderBlock, safeUrl, stylesSchema } from "@/lib/crm/emailDesign";
import { cn } from "@/presentation/ui/cn";
import { crmInput } from "../../ui";
import { ChipEditor, useVarCatalog, VarPicker, type ChipEditorHandle } from "./vars";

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

const STYLES = stylesSchema.parse({});

/** `allowed`: solo esas variables (por ejemplo, donde no hay datos de cada persona). */
export function RichTextField({ value, onChange, maxLength, className, allowed }: { value: string; onChange: (v: string) => void; maxLength?: number; className?: string; allowed?: string[] }) {
  const ref = useRef<ChipEditorHandle>(null);
  const { vars, labels, samples, links } = useVarCatalog();
  const [menu, setMenu] = useState<null | "link" | "vars">(null);
  const [preview, setPreview] = useState(false);
  const [link, setLink] = useState({ text: "", url: "https://" });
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

  function openLink() {
    setLink({ text: ref.current?.selectedText() ?? "", url: "https://" });
    setMenu((m) => (m === "link" ? null : "link"));
  }

  const linkUrl = safeUrl(link.url);
  function applyLink() {
    if (!linkUrl) return;
    const label = (link.text.trim() || linkUrl).replace(/[[]]/g, "");
    ref.current?.insertText(`[${label}](${linkUrl})`);
    setMenu(null);
  }

  const html = useMemo(() => (preview ? renderBlock({ id: "preview", type: "text", text: value, align: "left" }, { clinicName: samples.clinica ?? "tu clínica", name: samples.nombre_completo, vars: samples }, STYLES) : ""), [preview, value, samples]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={box} role="toolbar" aria-label="Formato del texto" className="relative flex flex-wrap items-center gap-1.5">
        <ToolButton label="Negrita" onClick={() => ref.current?.wrap("**", "**", "texto")}>
          <Bold className="h-3.5 w-3.5" strokeWidth={2.2} /> Negrita
        </ToolButton>
        <ToolButton label="Cursiva" onClick={() => ref.current?.wrap("*", "*", "texto")}>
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
              {links.length ? (
                <label className="text-[11.5px] font-semibold text-slate-600">
                  Enlaces de la clínica
                  <select
                    className={cn(crmInput, "mt-1")}
                    value=""
                    onChange={(e) => {
                      const l = links.find((x) => x.url === e.target.value);
                      if (l) setLink((cur) => ({ ...cur, url: l.url, text: cur.text || l.label }));
                    }}
                  >
                    <option value="">Elegir uno…</option>
                    {Array.from(new Set(links.map((l) => l.group))).map((g) => (
                      <optgroup key={g} label={g}>
                        {links
                          .filter((l) => l.group === g)
                          .map((l) => (
                            <option key={l.url} value={l.url}>
                              {l.label}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              ) : null}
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
          <VarPicker
            vars={vars}
            allowed={allowed}
            className="absolute left-0 top-10"
            onPick={(k) => {
              ref.current?.insertVar(k);
              setMenu(null);
            }}
          />
        ) : null}
      </div>

      {preview ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Así lo lee {samples.nombre ?? "María"} (datos de ejemplo)</p>
          {/* renderBlock escapa todo el texto y solo deja enlaces http(s), mailto y tel. */}
          <div className="text-[14px]" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <ChipEditor ref={ref} multiline value={value} onChange={onChange} labels={labels} maxLength={maxLength} className={className} ariaLabel="Texto" />
      )}
    </div>
  );
}

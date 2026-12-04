"use client";

/**
 * Variables en el editor: nadie escribe ni ve `{{clave}}`. Los textos se editan en un campo donde cada
 * variable es una etiqueta con fondo («Nombre del paciente», «Hora de su cita») y se insertan desde un
 * menú agrupado. Por dentro el texto sigue guardándose con `{{clave}}`, igual que antes.
 */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Braces, Search } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { fallbackLabel, shortLabel, STATIC_VARS, VAR_GROUP_LABEL, VAR_SPLIT, VAR_TOKEN, keyOf, type VarDef, type VarGroup } from "@/lib/crm/emailVariables";
import { crmField } from "../../ui";

// ─── Catálogo (una sola carga por página) ────────────────────────────────────
export type VarLink = { label: string; url: string; group: string };
type Catalog = { vars: VarDef[]; links: VarLink[] };
const BASE: Catalog = { vars: STATIC_VARS, links: [] };
let cache: Promise<Catalog> | null = null;

function loadCatalog(): Promise<Catalog> {
  cache ??= fetch("/api/crm/email/variables")
    .then((r) => r.json())
    .then((j: { ok?: boolean; vars?: VarDef[]; links?: VarLink[] }) => (j?.ok && j.vars ? { vars: j.vars, links: j.links ?? [] } : BASE))
    .catch(() => {
      cache = null;
      return BASE;
    });
  return cache;
}

export function useVarCatalog() {
  const [cat, setCat] = useState<Catalog>(BASE);
  useEffect(() => {
    let alive = true;
    loadCatalog().then((c) => alive && setCat(c));
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => {
    const labels: Record<string, string> = Object.fromEntries(cat.vars.map((v) => [v.key, v.label]));
    const samples: Record<string, string> = Object.fromEntries(cat.vars.map((v) => [v.key, v.sample]));
    return { ...cat, labels, samples };
  }, [cat]);
}

// ─── Campo con etiquetas ─────────────────────────────────────────────────────
const CHIP_CLASS = "mx-px inline-block max-w-full cursor-default select-none rounded-full bg-[#dcf3f6] px-2 align-baseline text-[0.92em] font-semibold leading-[1.45] text-[#0b6b75]";
const ZWSP = "​";

function chipEl(key: string, label: string) {
  const s = document.createElement("span");
  s.contentEditable = "false";
  s.dataset.var = key;
  s.className = CHIP_CLASS;
  s.textContent = label;
  s.title = "Se cambia por el dato de cada persona";
  return s;
}

/** Dibuja el texto guardado: el texto tal cual y cada `{{clave}}` como etiqueta. */
function fill(root: HTMLElement, value: string, labels: Record<string, string>, multiline: boolean) {
  root.replaceChildren();
  value.split(VAR_SPLIT).forEach((part, i) => {
    if (i % 2) {
      const key = keyOf(part);
      root.appendChild(chipEl(key, labels[key] ?? fallbackLabel(key)));
      return;
    }
    part.split("\n").forEach((line, j) => {
      if (j) root.appendChild(document.createElement("br"));
      if (line) root.appendChild(document.createTextNode(line));
    });
  });
  // Un salto al final necesita un <br> extra para verse.
  if (multiline && value.endsWith("\n")) root.appendChild(document.createElement("br"));
}

/** Lee el campo de vuelta al formato guardado. */
function serialize(root: HTMLElement): string {
  let out = "";
  const walk = (n: Node) => {
    n.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) out += c.textContent ?? "";
      else if (c instanceof HTMLElement) {
        if (c.dataset.var) out += `{{${c.dataset.var}}}`;
        else if (c.tagName === "BR") out += "\n";
        else {
          // Algunos navegadores parten líneas con <div>.
          if ((c.tagName === "DIV" || c.tagName === "P") && out && !out.endsWith("\n")) out += "\n";
          walk(c);
        }
      }
    });
  };
  walk(root);
  if (root.lastChild?.nodeName === "BR") out = out.replace(/\n$/, "");
  return out.replace(/​/g, "").replace(/ /g, " ");
}

function hasTypedToken(root: HTMLElement) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (new RegExp(VAR_TOKEN.source, "i").test(n.textContent ?? "")) return true;
  return false;
}

function caretToEnd(root: HTMLElement) {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

export type ChipEditorHandle = {
  insertVar: (key: string) => void;
  insertText: (text: string) => void;
  /** Envuelve lo seleccionado (o un texto de ejemplo) con marcas de formato. */
  wrap: (before: string, after: string, placeholder: string) => void;
  selectedText: () => string;
};

// El último campo con foco: el menú de variables de la barra del lienzo inserta ahí.
let activeEditor: ChipEditorHandle | null = null;
export function insertIntoActive(key: string) {
  if (!activeEditor) return false;
  activeEditor.insertVar(key);
  return true;
}

type ChipEditorProps = {
  value: string;
  onChange: (v: string) => void;
  labels: Record<string, string>;
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
};

export const ChipEditor = forwardRef<ChipEditorHandle, ChipEditorProps>(function ChipEditor({ value, onChange, labels, multiline = false, maxLength, placeholder, disabled, className, ariaLabel }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const shown = useRef<{ value: string; labels: Record<string, string> } | null>(null);
  const range = useRef<Range | null>(null);
  const [empty, setEmpty] = useState(!value);

  // Solo se vuelve a dibujar si el valor cambió desde fuera (deshacer, plantilla) o llegaron los nombres.
  useLayoutEffect(() => {
    const root = el.current;
    if (!root || (shown.current && shown.current.value === value && shown.current.labels === labels)) return;
    fill(root, value, labels, multiline);
    shown.current = { value, labels };
    setEmpty(!value);
  }, [value, labels, multiline]);

  // Respeta un <fieldset disabled> de más arriba (un div editable no lo hereda solo).
  useEffect(() => {
    const root = el.current;
    if (root) root.contentEditable = disabled || root.closest("fieldset[disabled]") ? "false" : "true";
  });

  // Recuerda dónde estaba el cursor, para insertar ahí aunque el foco se vaya a un menú.
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      const root = el.current;
      if (root && sel && sel.rangeCount && root.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  function emit() {
    const root = el.current;
    if (!root) return;
    let next = serialize(root);
    if (!multiline) next = next.replace(/\n/g, " ");
    if (maxLength && next.length > maxLength) {
      fill(root, shown.current?.value ?? "", labels, multiline);
      caretToEnd(root);
      return;
    }
    // Si alguien pegó o escribió una variable a mano, se vuelve etiqueta.
    if (hasTypedToken(root)) {
      fill(root, next, labels, multiline);
      caretToEnd(root);
    }
    shown.current = { value: next, labels };
    setEmpty(!next);
    onChange(next);
  }

  function currentRange() {
    const root = el.current!;
    const r = range.current && root.contains(range.current.commonAncestorContainer) ? range.current : null;
    if (r) return r;
    const end = document.createRange();
    end.selectNodeContents(root);
    end.collapse(false);
    return end;
  }

  function insertNodes(nodes: Node[]) {
    const root = el.current;
    if (!root || root.contentEditable !== "true" || !nodes.length) return;
    const r = currentRange();
    root.focus();
    r.deleteContents();
    const frag = document.createDocumentFragment();
    nodes.forEach((n) => frag.appendChild(n));
    const lastNode = nodes[nodes.length - 1];
    r.insertNode(frag);
    const after = document.createRange();
    after.setStartAfter(lastNode);
    after.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(after);
    range.current = after.cloneRange();
    emit();
  }

  const handle: ChipEditorHandle = {
    insertVar: (key) => insertNodes([chipEl(key, labels[key] ?? fallbackLabel(key)), document.createTextNode(ZWSP)]),
    insertText: (text) => insertNodes([document.createTextNode(text)]),
    wrap: (before, after, placeholder) => {
      const root = el.current;
      if (!root || root.contentEditable !== "true") return;
      const r = currentRange();
      const inner = r.collapsed ? document.createTextNode(placeholder) : r.extractContents();
      const nodes: Node[] = [document.createTextNode(before), ...(inner instanceof DocumentFragment ? Array.from(inner.childNodes) : [inner]), document.createTextNode(after)];
      insertNodes(nodes);
    },
    selectedText: () => (range.current && el.current?.contains(range.current.commonAncestorContainer) ? range.current.toString().replace(/​/g, "") : ""),
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;
  useImperativeHandle(ref, () => ({
    insertVar: (k) => handleRef.current.insertVar(k),
    insertText: (t) => handleRef.current.insertText(t),
    wrap: (b, a, p) => handleRef.current.wrap(b, a, p),
    selectedText: () => handleRef.current.selectedText(),
  }));
  const proxy = useRef<ChipEditorHandle>({
    insertVar: (k) => handleRef.current.insertVar(k),
    insertText: (t) => handleRef.current.insertText(t),
    wrap: (b, a, p) => handleRef.current.wrap(b, a, p),
    selectedText: () => handleRef.current.selectedText(),
  });
  useEffect(
    () => () => {
      if (activeEditor === proxy.current) activeEditor = null;
    },
    []
  );

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (multiline) document.execCommand("insertLineBreak");
      return;
    }
    // Sin formato del navegador (<b>, <i>): el formato va con la barra.
    if ((e.ctrlKey || e.metaKey) && ["b", "i", "u"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === "b") handle.wrap("**", "**", "texto");
      if (e.key.toLowerCase() === "i") handle.wrap("*", "*", "texto");
    }
  }

  return (
    <div className="relative">
      <div
        ref={el}
        role="textbox"
        aria-multiline={multiline}
        aria-label={ariaLabel}
        tabIndex={0}
        suppressContentEditableWarning
        spellCheck
        onInput={emit}
        onKeyDown={onKeyDown}
        onFocus={() => (activeEditor = proxy.current)}
        onPaste={(e) => {
          e.preventDefault();
          let text = e.clipboardData.getData("text/plain");
          if (!multiline) text = text.replace(/\s*\n\s*/g, " ");
          document.execCommand("insertText", false, text);
        }}
        onDrop={(e) => e.preventDefault()}
        className={cn(crmField, "whitespace-pre-wrap break-words", multiline ? "py-2 leading-relaxed" : "min-h-9 py-[7px] leading-[20px]", className)}
      />
      {empty && placeholder ? <span className={cn("pointer-events-none absolute left-3 text-[13px] text-slate-400", multiline ? "top-2" : "top-[8px]")}>{placeholder}</span> : null}
    </div>
  );
});

// ─── Menú de variables ───────────────────────────────────────────────────────
const GROUP_ORDER: VarGroup[] = ["persona", "cita", "clinica", "fechas", "evento", "promocion"];
const EMPTY_HINT: Partial<Record<VarGroup, string>> = {
  evento: "No hay eventos próximos. Crea uno en Eventos y aparecerá aquí.",
  promocion: "No hay promociones vigentes. Crea una en Promociones y aparecerá aquí.",
};

export function VarPicker({ vars, allowed, onPick, className }: { vars: VarDef[]; allowed?: string[]; onPick: (key: string) => void; className?: string }) {
  const [q, setQ] = useState("");
  const list = allowed ? vars.filter((v) => allowed.includes(v.key)) : vars;
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const shown = q.trim() ? list.filter((v) => norm(`${v.label} ${v.owner ?? ""} ${VAR_GROUP_LABEL[v.group]}`).includes(norm(q.trim()))) : list;
  const groups = GROUP_ORDER.filter((g) => !allowed || list.some((v) => v.group === g));
  return (
    <div role="menu" aria-label="Variables" className={cn("zs-in z-30 flex max-h-[360px] w-[300px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg", className)}>
      <div className="border-b border-slate-100 p-2">
        <label className="flex h-8 items-center gap-2 rounded-lg bg-slate-50 px-2.5 text-slate-400">
          <Search className="h-3.5 w-3.5" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar dato…" aria-label="Buscar variable" className="w-full bg-transparent text-[12.5px] text-slate-800 outline-none placeholder:text-slate-400" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {groups.map((g) => {
          const items = shown.filter((v) => v.group === g);
          if (!items.length && (q.trim() || !EMPTY_HINT[g])) return null;
          const owners = Array.from(new Set(items.map((v) => v.owner ?? "")));
          return (
            <div key={g} className="mb-1">
              <p className="px-2.5 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">{VAR_GROUP_LABEL[g]}</p>
              {!items.length ? <p className="px-2.5 pb-1.5 text-[11.5px] text-slate-500">{EMPTY_HINT[g]}</p> : null}
              {owners.map((owner) => (
                <div key={owner}>
                  {owner ? <p className="truncate px-2.5 pt-1 text-[11.5px] font-semibold text-slate-700">{owner}</p> : null}
                  {items
                    .filter((v) => (v.owner ?? "") === owner)
                    .map((v) => (
                      <button
                        key={v.key}
                        type="button"
                        role="menuitem"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onPick(v.key)}
                        title={v.hint}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-50"
                      >
                        <span className={cn(CHIP_CLASS, "text-[11.5px]")}>{owner ? shortLabel(v) : v.label}</span>
                        <span className="min-w-0 truncate text-[11px] text-slate-400">{v.sample}</span>
                      </button>
                    ))}
                </div>
              ))}
            </div>
          );
        })}
        {!shown.length ? <p className="px-2.5 py-3 text-center text-[12px] text-slate-500">Nada con ese nombre.</p> : null}
      </div>
    </div>
  );
}

/** Botón «Variable» con su menú; se cierra al elegir, con Escape o al hacer clic fuera. */
export function VarButton({ onPick, allowed, compact, align = "right", label = "Variable" }: { onPick: (key: string) => void; allowed?: string[]; compact?: boolean; align?: "left" | "right"; label?: string }) {
  const { vars } = useVarCatalog();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Insertar variable"
        title="Insertar un dato de cada persona, la clínica, un evento o una promoción"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-1 rounded-lg font-semibold transition hover:text-accent-strong",
          compact ? "h-7 px-1.5 text-[11.5px] text-slate-500 hover:bg-slate-100" : "h-8 border border-slate-200 bg-white px-2 text-[12.5px] text-slate-700 hover:border-accent",
          open && "text-accent-strong"
        )}
      >
        <Braces className="h-3.5 w-3.5" strokeWidth={2} /> {label}
      </button>
      {open ? (
        <VarPicker
          vars={vars}
          allowed={allowed}
          className={cn("absolute top-9", align === "right" ? "right-0" : "left-0")}
          onPick={(k) => {
            onPick(k);
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** Campo de una línea (asunto, título, texto de botón) con etiquetas y su botón «Variable». */
export function ChipField({ value, onChange, maxLength, placeholder, disabled, allowed, ariaLabel }: { value: string; onChange: (v: string) => void; maxLength?: number; placeholder?: string; disabled?: boolean; allowed?: string[]; ariaLabel?: string }) {
  const { labels } = useVarCatalog();
  const ed = useRef<ChipEditorHandle>(null);
  return (
    <div className="relative">
      <ChipEditor ref={ed} value={value} onChange={onChange} labels={labels} maxLength={maxLength} placeholder={placeholder} disabled={disabled} ariaLabel={ariaLabel} className="pr-[92px]" />
      {disabled ? null : (
        <div className="absolute right-1 top-1">
          <VarButton compact allowed={allowed} onPick={(k) => ed.current?.insertVar(k)} />
        </div>
      )}
    </div>
  );
}

/** Atajos a enlaces de la clínica: reserva online, reseñas y la página de cada evento o promoción. */
export function QuickLinks({ onPick }: { onPick: (url: string) => void }) {
  const { links } = useVarCatalog();
  if (!links.length) return null;
  return (
    <select
      aria-label="Usar un enlace de la clínica"
      className={cn(crmField, "mt-1.5 h-8 w-full text-[12.5px] text-slate-600")}
      value=""
      onChange={(e) => e.target.value && onPick(e.target.value)}
    >
      <option value="">Usar un enlace de la clínica…</option>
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
  );
}

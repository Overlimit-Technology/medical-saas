"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { Node, mergeAttributes } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import TextAlign from "@tiptap/extension-text-align";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Heading2,
  Heading3,
  Undo,
  Redo,
  Link2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Table2,
  Rows3,
  Columns3,
  Trash2,
} from "lucide-react";
import type { EmailTemplateVariable } from "@/domain/clinic-settings/entities/EmailTemplate";

/** Lo que el editor expone al padre para insertar datos automáticos donde está el cursor. */
export type WysiwygEditorApi = {
  insertVariable: (key: string) => void;
  focus: () => void;
  /** PA07: línea horizontal, que en los documentos PDF es un salto de página. */
  insertPageBreak: () => void;
};

type WysiwygEditorProps = {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  variables?: EmailTemplateVariable[];
  /** Oculta la barra de variables de abajo (cuando el padre muestra su propio panel). */
  hideVariableBar?: boolean;
  onReady?: (api: WysiwygEditorApi) => void;
  onFocus?: () => void;
  /** F-007: permite tablas (documentos en PDF). En correos no, porque cada cliente de correo las dibuja distinto. */
  tables?: boolean;
};

const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/**
 * Convierte los `{{dato}}` sueltos del HTML guardado en etiquetas del editor. Las que ya vienen
 * como etiqueta (`<span data-variable>`) se dejan igual.
 */
export function wrapVariables(html: string): string {
  return html
    .split(/(<span[^>]*data-variable[^>]*>[\s\S]*?<\/span>)/g)
    .map((part) =>
      part.startsWith("<span") && part.includes("data-variable")
        ? part
        : part.replace(VARIABLE_PATTERN, (_m, key: string) => `<span data-variable="${key}">{{${key}}}</span>`),
    )
    .join("");
}

/**
 * Dato automático (nombre del paciente, fecha de la cita...). En el editor se ve como una etiqueta
 * de color con su nombre legible; al guardar queda como `{{clave}}`, que es lo que el servidor reemplaza.
 */
function createVariableNode(labels: Record<string, string>) {
  return Node.create({
    name: "variable",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        key: {
          default: "",
          parseHTML: (el) => el.getAttribute("data-variable") ?? "",
          renderHTML: (attrs) => ({ "data-variable": attrs.key }),
        },
      };
    },
    parseHTML() {
      return [{ tag: "span[data-variable]" }];
    },
    renderHTML({ node, HTMLAttributes }) {
      return ["span", mergeAttributes(HTMLAttributes), `{{${node.attrs.key}}}`];
    },
    renderText({ node }) {
      return `{{${node.attrs.key}}}`;
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("span");
        dom.className = "zs-var-chip";
        dom.contentEditable = "false";
        dom.textContent = labels[node.attrs.key as string] ?? node.attrs.key;
        dom.title = "Se completa solo con los datos reales";
        return { dom };
      };
    },
  });
}

export default function WysiwygEditor({
  content,
  onChange,
  placeholder = "Escribe aquí...",
  variables,
  hideVariableBar = false,
  onReady,
  onFocus,
  tables = false,
}: WysiwygEditorProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [labels] = useState(() => Object.fromEntries((variables ?? []).map((v) => [v.key, v.label])));

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      Placeholder.configure({ placeholder }),
      Link.configure({ openOnClick: false, autolink: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      createVariableNode(labels),
      ...(tables ? [Table.configure({ resizable: false }), TableRow, TableHeader, TableCell] : []),
    ],
    content: wrapVariables(content),
    immediatelyRender: false,
    onUpdate({ editor: ed }) {
      onChangeRef.current(ed.getHTML());
    },
    onFocus() {
      onFocusRef.current?.();
    },
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none min-h-[260px] px-5 py-4 outline-none focus:outline-none text-ink leading-relaxed [&_p]:my-1.5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-2 [&_h3]:mb-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0 [&_a]:text-accent-strong [&_a]:underline [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_th]:border [&_th]:border-line [&_th]:bg-surface-2 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_td_p]:my-0 [&_th_p]:my-0",
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    const wrapped = wrapVariables(content);
    if (editor.getHTML() !== wrapped && editor.getHTML() !== content) {
      editor.commands.setContent(wrapped, { emitUpdate: false });
    }
  }, [content, editor]);

  useEffect(() => {
    if (!editor || !onReady) return;
    onReady({
      insertVariable: (key) => {
        editor.chain().focus().insertContent([{ type: "variable", attrs: { key } }, { type: "text", text: " " }]).run();
      },
      focus: () => editor.commands.focus(),
      insertPageBreak: () => {
        editor.chain().focus().setHorizontalRule().run();
      },
    });
  }, [editor, onReady]);

  if (!editor) return null;

  const applyLink = () => {
    if (linkUrl) {
      editor.chain().focus().setLink({ href: linkUrl }).run();
      setLinkUrl("");
      setShowLinkInput(false);
    }
  };

  const insertVariable = (key: string) => {
    editor.chain().focus().insertContent([{ type: "variable", attrs: { key } }, { type: "text", text: " " }]).run();
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
      {/* Barra de formato: botones con nombre en el tooltip */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface-2 px-2 py-2">
        <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive("bold")} title="Negrita (Ctrl+B)">
          <Bold className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive("italic")} title="Cursiva (Ctrl+I)">
          <Italic className="h-4 w-4" />
        </ToolbarButton>

        <div className="mx-1 h-5 w-px bg-line" />

        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive("heading", { level: 2 })} title="Título">
          <Heading2 className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={editor.isActive("heading", { level: 3 })} title="Subtítulo">
          <Heading3 className="h-4 w-4" />
        </ToolbarButton>

        <div className="mx-1 h-5 w-px bg-line" />

        <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive("bulletList")} title="Lista">
          <List className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive("orderedList")} title="Lista numerada">
          <ListOrdered className="h-4 w-4" />
        </ToolbarButton>

        <div className="mx-1 h-5 w-px bg-line" />

        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign("left").run()} active={editor.isActive({ textAlign: "left" })} title="Alinear a la izquierda">
          <AlignLeft className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign("center").run()} active={editor.isActive({ textAlign: "center" })} title="Centrar">
          <AlignCenter className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign("right").run()} active={editor.isActive({ textAlign: "right" })} title="Alinear a la derecha">
          <AlignRight className="h-4 w-4" />
        </ToolbarButton>

        <div className="mx-1 h-5 w-px bg-line" />

        {tables ? (
          <>
            <ToolbarButton onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} active={editor.isActive("table")} title="Insertar tabla (3 × 3, con fila de títulos)">
              <Table2 className="h-4 w-4" />
            </ToolbarButton>
            {/* Siempre visibles: el editor no se vuelve a dibujar al mover el cursor; fuera de una tabla no hacen nada. */}
            {(
              <>
                <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} title="Agregar fila debajo (con el cursor en la tabla)">
                  <Rows3 className="h-4 w-4" />
                </ToolbarButton>
                <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} title="Agregar columna a la derecha (con el cursor en la tabla)">
                  <Columns3 className="h-4 w-4" />
                </ToolbarButton>
                <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} title="Quitar esta fila (con el cursor en la tabla)">
                  <span className="text-[11px] font-semibold">−F</span>
                </ToolbarButton>
                <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} title="Quitar esta columna (con el cursor en la tabla)">
                  <span className="text-[11px] font-semibold">−C</span>
                </ToolbarButton>
                <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} title="Quitar la tabla (con el cursor en la tabla)">
                  <Trash2 className="h-4 w-4" />
                </ToolbarButton>
              </>
            )}
            <div className="mx-1 h-5 w-px bg-line" />
          </>
        ) : null}

        <ToolbarButton onClick={() => setShowLinkInput((v) => !v)} active={editor.isActive("link") || showLinkInput} title="Agregar enlace">
          <Link2 className="h-4 w-4" />
        </ToolbarButton>

        {showLinkInput && (
          <div className="flex gap-1">
            <input
              type="text"
              placeholder="https://..."
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyLink();
                if (e.key === "Escape") {
                  setShowLinkInput(false);
                  setLinkUrl("");
                }
              }}
              className="rounded-lg border border-line px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-accent"
              aria-label="Dirección del enlace"
              autoFocus
            />
            <button type="button" onClick={applyLink} className="rounded-lg bg-accent px-2.5 py-1 text-xs font-medium text-on-accent hover:bg-accent-strong">
              Agregar
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLinkInput(false);
                setLinkUrl("");
              }}
              className="rounded-lg px-2 py-1 text-xs font-medium text-ink-2 hover:bg-line"
            >
              Cancelar
            </button>
          </div>
        )}

        <div className="flex-1" />

        <ToolbarButton onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} title="Deshacer">
          <Undo className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} title="Rehacer">
          <Redo className="h-4 w-4" />
        </ToolbarButton>
      </div>

      {/* Area de edicion */}
      <EditorContent editor={editor} />

      {/* Variables bajo el editor (si el padre no muestra su propio panel) */}
      {!hideVariableBar && variables && variables.length > 0 && (
        <div className="border-t border-line bg-surface-2 px-3 py-2.5">
          <p className="mb-2 text-[11px] font-medium text-ink-3">Insertar dato automático</p>
          <div className="flex flex-wrap gap-1.5">
            {variables.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => insertVariable(v.key)}
                title={`Ejemplo: ${v.example}`}
                className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-2 transition hover:border-accent hover:text-accent-strong"
              >
                + {v.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ToolbarButton({
  onClick,
  active,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
        active ? "bg-accent-soft text-accent-strong" : "text-ink-2 hover:bg-surface hover:text-ink"
      } ${disabled ? "cursor-not-allowed opacity-30" : ""}`}
    >
      {children}
    </button>
  );
}

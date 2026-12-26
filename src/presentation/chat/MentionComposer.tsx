"use client";

import { useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/presentation/ui";
import { MENTION_ALL } from "@/lib/chat/groups";

/**
 * F-032 · Caja de texto del chat con «@» para mencionar. Con `members` vacío se comporta como un textarea común
 * (conversaciones de a dos). Las flechas eligen, Enter o Tab completa y Escape cierra la lista.
 */
export type MentionMember = { id: string; name: string };

export function MentionComposer({
  value,
  onChange,
  onPaste,
  placeholder,
  label = "Mensaje",
  className,
  members,
}: {
  value: string;
  onChange: (v: string) => void;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  placeholder?: string;
  /** Nombre del campo para lectores de pantalla. */
  label?: string;
  className?: string;
  members: MentionMember[];
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ q: string; start: number } | null>(null);
  const [cursor, setCursor] = useState(0);

  const options = useMemo(() => {
    if (!mention || !members.length) return [];
    const q = mention.q.toLowerCase();
    const all = [...members, { id: MENTION_ALL, name: MENTION_ALL }];
    return all.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 6);
  }, [mention, members]);

  const detect = (text: string, caret: number) => {
    if (!members.length) return;
    const m = /(^|\s)@([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .'-]{0,30})$/.exec(text.slice(0, caret));
    if (m && !/\s{2}/.test(m[2])) setMention({ q: m[2], start: caret - m[2].length - 1 });
    else setMention(null);
    setCursor(0);
  };

  const pick = (member: MentionMember) => {
    if (!mention) return;
    const el = ref.current;
    const caret = el?.selectionStart ?? value.length;
    onChange(`${value.slice(0, mention.start)}@${member.name} ${value.slice(caret)}`);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + member.name.length + 2;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mention || !options.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => (c + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(options[cursor]);
    } else if (e.key === "Escape") {
      setMention(null);
    }
  };

  return (
    <div className="relative flex-1">
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => window.setTimeout(() => setMention(null), 150)}
        rows={1}
        placeholder={placeholder}
        aria-label={label}
        className={cn("w-full", className)}
      />
      {mention && options.length ? (
        <ul role="listbox" aria-label="Mencionar a" className="zs-glass-strong zs-pop-menu absolute bottom-[calc(100%+6px)] left-0 z-30 w-64 rounded-xl p-1" style={{ "--oy": "100%" } as CSSProperties}>
          {options.map((m, i) => (
            <li key={m.id} role="option" aria-selected={i === cursor}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(m);
                }}
                className={cn("w-full truncate rounded-lg px-2.5 py-1.5 text-left text-sm", i === cursor ? "bg-white text-ink" : "text-ink-2 hover:bg-white")}
              >
                @{m.name}
                {m.id === MENTION_ALL ? <span className="ml-1 text-xs text-ink-3">(todo el grupo)</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** «@Nombre» y «@todos» resaltados en un mensaje del grupo. En la burbuja propia (fondo de color) van subrayados. */
export function withMentions(text: string, names: string[], own = false): ReactNode {
  const used = [...names, MENTION_ALL].filter((n) => n && text.toLowerCase().includes(`@${n.toLowerCase()}`)).sort((a, b) => b.length - a.length);
  if (!used.length) return text;
  const re = new RegExp(`(@(?:${used.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "gi");
  return text.split(re).map((part, i) => (i % 2 === 1 ? <b key={i} className={own ? "font-semibold underline decoration-2 underline-offset-2" : "font-semibold text-accent-strong"}>{part}</b> : part));
}

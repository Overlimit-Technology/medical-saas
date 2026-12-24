"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { Button, Field, IconButton, Input } from "@/presentation/ui";
import { Choice, ItemList, ItemRow } from "../kit";

export const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

/** Subir, bajar y quitar: lo mismo para una pregunta y para una parte. */
export function RowActions({ at, count, onMove, onRemove, removeLabel }: { at: number; count: number; onMove: (to: number) => void; onRemove: () => void; removeLabel: string }) {
  return (
    <div className="flex flex-wrap gap-1 border-t border-slate-200/80 pt-3">
      <Button size="sm" variant="ghost" icon={ArrowUp} disabled={at === 0} onClick={() => onMove(at - 1)}>Subir</Button>
      <Button size="sm" variant="ghost" icon={ArrowDown} disabled={at === count - 1} onClick={() => onMove(at + 1)}>Bajar</Button>
      <Button size="sm" variant="ghost" icon={Trash2} className="ml-auto !text-danger" onClick={onRemove}>{removeLabel}</Button>
    </div>
  );
}

type Props<Q> = {
  /** Nombre de la lista para el lector de pantalla. */
  label: string;
  items: Q[];
  onChange: (items: Q[]) => void;
  kinds: (q: Q) => Array<{ value: string; label: string }>;
  kindOf: (q: Q) => string;
  /** Qué cambia al elegir otra forma de responder. */
  setKind: (q: Q, kind: string) => Partial<Q>;
  /** Cómo se responde, en una línea: «Elegir una: Sí, No». */
  detail: (q: Q) => string;
  extra?: (q: Q, set: (patch: Partial<Q>) => void) => ReactNode;
  blank: () => Q;
  /** Las que siempre van al final (la firma): lo nuevo se agrega antes. */
  last?: (q: Q) => boolean;
  max: number;
  /** Largo máximo de la pregunta. */
  maxLabel?: number;
};

/** Preguntas de una ficha o de un documento: una línea cada una, y se abre la que quieres cambiar. */
export function Questions<Q extends { id: string; label: string }>({ label, items, onChange, kinds, kindOf, setKind, detail, extra, blank, last, max, maxLabel = 80 }: Props<Q>) {
  const [open, setOpen] = useState<string | null>(null);
  const set = (id: string, patch: Partial<Q>) => onChange(items.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const add = () => {
    const q = blank();
    let at = items.length;
    while (last && at > 0 && last(items[at - 1])) at--;
    onChange([...items.slice(0, at), q, ...items.slice(at)]);
    setOpen(q.id);
  };
  return (
    <div className="flex flex-col gap-3">
      {items.length ? (
        <ItemList label={label}>
          {items.map((q, at) => (
            <ItemRow key={q.id} title={q.label.trim() || "Pregunta nueva"} detail={detail(q)} open={open === q.id} onToggle={() => setOpen(open === q.id ? null : q.id)}>
              <Field label="Pregunta"><Input value={q.label} maxLength={maxLabel} autoFocus={!q.label} placeholder="Escríbela como la quieres leer" onChange={(e) => set(q.id, { label: e.target.value } as Partial<Q>)} /></Field>
              <Choice label="¿Cómo se responde?" value={kindOf(q)} options={kinds(q)} onChange={(k) => set(q.id, setKind(q, k))} />
              {extra?.(q, (patch) => set(q.id, patch))}
              <RowActions at={at} count={items.length} onMove={(to) => onChange(move(items, at, to))} onRemove={() => onChange(items.filter((x) => x.id !== q.id))} removeLabel="Quitar pregunta" />
            </ItemRow>
          ))}
        </ItemList>
      ) : null}
      {items.length < max ? <Button variant="secondary" size="sm" icon={Plus} className="self-start" onClick={add}>Agregar pregunta</Button> : <p className="text-[14px] text-ink-2">Llegaste al máximo de {max} preguntas aquí.</p>}
    </div>
  );
}

/** Las respuestas posibles, una por línea. Enter agrega la siguiente. */
export function OptionsEditor({ label = "Respuestas para elegir", hint, options, onChange, max = 20 }: { label?: string; hint?: string; options: string[]; onChange: (options: string[]) => void; max?: number }) {
  const [fresh, setFresh] = useState(-1);
  const list = options.length ? options : [""];
  const add = (after: number) => {
    if (list.length >= max) return;
    onChange([...list.slice(0, after + 1), "", ...list.slice(after + 1)]);
    setFresh(after + 1);
  };
  return (
    <div>
      <p className="text-[14px] font-semibold text-ink">{label}</p>
      {hint ? <p className="mt-0.5 text-[14px] text-ink-2">{hint}</p> : null}
      <ul className="mt-2 flex max-w-[460px] flex-col gap-2">
        {list.map((o, at) => (
          <li key={at} className="flex items-center gap-1">
            <span className="min-w-0 flex-1">
              <Input
                value={o}
                maxLength={60}
                autoFocus={at === fresh}
                aria-label={`Respuesta ${at + 1}`}
                placeholder={`Respuesta ${at + 1}`}
                // Los documentos guardan las respuestas separadas por coma: aquí no se puede escribir una.
                onChange={(e) => onChange(list.map((x, k) => (k === at ? e.target.value.replace(/,/g, "") : x)))}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  add(at);
                }}
              />
            </span>
            <IconButton icon={X} label={`Quitar respuesta ${at + 1}`} disabled={list.length === 1} onClick={() => onChange(list.filter((_, k) => k !== at))} />
          </li>
        ))}
      </ul>
      {list.length < max ? <Button size="sm" variant="ghost" icon={Plus} className="mt-1.5" onClick={() => add(list.length - 1)}>Agregar respuesta</Button> : null}
    </div>
  );
}

/** Mensaje si a una lista le faltan respuestas o hay dos iguales. */
export function optionsProblem(question: string, options: string[]): string | null {
  const filled = options.map((o) => o.trim()).filter(Boolean);
  if (filled.length < 2) return `«${question}» necesita al menos dos respuestas para elegir.`;
  if (new Set(filled.map((o) => o.toLowerCase())).size < filled.length) return `«${question}» tiene una respuesta repetida.`;
  return null;
}

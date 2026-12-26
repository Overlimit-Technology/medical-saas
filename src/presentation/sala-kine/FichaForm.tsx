"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Plus, TriangleAlert, X } from "lucide-react";
import { Button, Input, Textarea, cn } from "@/presentation/ui";
import AttentionFieldInput, { displayValue } from "@/presentation/consultation/components/AttentionFieldInput";
import { NOTE_FORMATS, type AttentionField } from "@/lib/clinical/attentionTypes";
import { ALERT_FIELDS, type AlertKey } from "@/lib/clinical/background";
import { F, SESSION_KEY, copyPrevious, missingToClose, noteRequired, readExercises, writeExercises, type Exercise, type Values } from "@/lib/sala-kine/ficha";
import { dayOf, hourOf, type Ficha } from "./salaApi";

type Open = Extract<Ficha, { state: "open" }>;
type New = Extract<Ficha, { state: "new" }>;
type Closed = Extract<Ficha, { state: "closed" }>;

type SaveNote = (key: AlertKey, text: string) => Promise<string | null>;

/** Alergias y contraindicaciones. Si nadie las ha preguntado, se anotan aquí mismo. */
export function Alerts({ ficha, onSave }: { ficha: Ficha; onSave: SaveNote }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2 px-3 py-2.5 text-sm">
      {ALERT_FIELDS.map((f) => (
        <Alert key={f.key} field={f} value={ficha.alerts[f.key].trim()} onSave={ficha.canNote[f.key] ? (text) => onSave(f.key, text) : null} />
      ))}
    </div>
  );
}

const linkish = "min-h-8 rounded-full px-1.5 font-semibold text-accent-strong hover:underline disabled:opacity-60";

function Alert({ field, value, onSave }: { field: (typeof ALERT_FIELDS)[number]; value: string; onSave: ((text: string) => Promise<string | null>) | null }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alert = Boolean(value) && !/^(sin|no|ninguna?)\b/i.test(value);
  const save = async (next: string) => {
    if (!onSave || busy) return;
    setBusy(true);
    const failed = await onSave(next);
    setBusy(false);
    setError(failed);
    if (!failed) setText(null);
  };
  return (
    <div>
      <div className={cn("flex flex-wrap items-center gap-x-1.5", alert ? "font-medium text-danger" : "text-ink-2")}>
        {alert ? <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden /> : null}
        <span className="shrink-0">{field.label}:</span>
        <span className="min-w-0 whitespace-pre-line break-words">{value || "pregúntale"}</span>
        {onSave && text === null ? (
          value ? (
            <button type="button" className={cn(linkish, "ml-auto")} aria-label={`Cambiar ${field.label.toLowerCase()}`} onClick={() => setText(value)}>Cambiar</button>
          ) : (
            <span className="ml-auto flex">
              <button type="button" disabled={busy} className={linkish} aria-label={field.none} onClick={() => void save(field.none)}>No tiene</button>
              <button type="button" disabled={busy} className={linkish} aria-label={`Anotar ${field.label.toLowerCase()}`} onClick={() => setText("")}>Anotar</button>
            </span>
          )
        ) : null}
      </div>
      {text !== null ? (
        <form className="mt-1.5 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 1) void save(text.trim()); }}>
          <Input autoFocus value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder={field.placeholder} aria-label={field.label} className="min-w-40 flex-1" />
          <Button type="submit" size="sm" loading={busy} disabled={text.trim().length < 2}>Guardar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setText(null); setError(null); }}>Cancelar</Button>
        </form>
      ) : null}
      {error ? <p role="alert" className="mt-1 text-danger">{error}</p> : null}
    </div>
  );
}

export function StartForm({ ficha, busy, onStart }: { ficha: New; busy: boolean; onStart: (typeKey: string, signer: string | null) => void }) {
  const [type, setType] = useState<string>(ficha.suggested);
  const [signer, setSigner] = useState(ficha.patient.name);
  const [agreed, setAgreed] = useState(false);
  const ready = !ficha.missingConsents.length && (!ficha.needsConsent || (agreed && signer.trim().length > 1));
  return (
    <div className="flex flex-col gap-4">
      {ficha.types.length > 1 ? (
        <div role="radiogroup" aria-label="Tipo de atención" className="flex flex-wrap gap-1.5">
          {ficha.types.map((t) => (
            <button key={t.key} type="button" role="radio" aria-checked={type === t.key} onClick={() => setType(t.key)} className={cn("min-h-9 rounded-full border px-3.5 text-sm font-medium", type === t.key ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-ink-2 hover:border-accent")}>{t.label}</button>
          ))}
        </div>
      ) : null}
      {ficha.missingConsents.length ? <p role="alert" className="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm text-ink">Antes de empezar, el paciente tiene que firmar: {ficha.missingConsents.join(", ")}. Se pide en recepción.</p> : null}
      {ficha.needsConsent ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-line p-3 text-sm">
          <label className="flex items-start gap-2 text-ink">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 accent-[rgb(var(--rd-accent))]" />
            Le expliqué al paciente su estado, la atención, las alternativas y los riesgos, y acepta atenderse.
          </label>
          <label className="flex flex-col gap-1 font-medium text-ink">Quién acepta<Input value={signer} onChange={(e) => setSigner(e.target.value)} maxLength={120} /></label>
        </div>
      ) : null}
      <Button size="lg" loading={busy} disabled={!ready} onClick={() => onStart(type, ficha.needsConsent ? signer.trim() : null)}>Empezar</Button>
    </div>
  );
}

const small = "h-10 rounded-xl border border-line bg-surface px-2 text-sm tabular-nums text-ink focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/20";

function Exercises({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [rows, setRows] = useState<Exercise[]>(() => readExercises(value));
  const sent = useRef(value);
  // Cambió desde afuera (copiar la sesión anterior): se vuelve a leer.
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setRows(readExercises(value));
  }, [value]);
  const save = (next: Exercise[]) => {
    setRows(next);
    sent.current = writeExercises(next);
    onChange(sent.current);
  };
  const set = (i: number, patch: Partial<Exercise>) => save(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13.5px] font-medium text-ink">Ejercicios</p>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-2">
          <div className="flex gap-1.5">
            <input value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label={`Ejercicio ${i + 1}`} placeholder="Sentadilla" maxLength={120} className={cn(small, "min-w-0 flex-1")} />
            <button type="button" aria-label={`Quitar ${r.name || "ejercicio"}`} onClick={() => save(rows.filter((_, j) => j !== i))} className="grid h-10 w-10 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([["sets", "Series"], ["reps", "Repeticiones"], ["load", "Peso (kg)"]] as const).map(([k, label]) => (
              <label key={k} className="flex flex-col gap-0.5 text-[11.5px] text-ink-2">
                {label}
                <input inputMode="decimal" value={r[k]} maxLength={k === "load" ? 6 : 3} onChange={(e) => set(i, { [k]: e.target.value.replace(k === "load" ? /[^\d.,]/g : /\D/g, "") })} className={cn(small, "w-full text-center")} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <Button variant="secondary" size="sm" icon={Plus} onClick={() => setRows([...rows, { name: "", sets: "", reps: "", load: "" }])}>Agregar ejercicio</Button>
    </div>
  );
}

const previousFor = (ficha: Open, id: string) => (ficha.previous?.values[id] ? { value: ficha.previous.values[id], at: ficha.previous.at } : undefined);

export function OpenForm({ ficha, values, onChange, onClose, busy, error }: { ficha: Open; values: Values; onChange: (patch: Values) => void; onClose: () => void; busy: boolean; error: string | null }) {
  const [tried, setTried] = useState(false);
  const short = ficha.type?.key === SESSION_KEY;
  const missing = short ? missingToClose(values) : [];
  const fields = ficha.type?.blocks.flatMap((b) => b.fields) ?? [];
  const one = (id: string, over: Partial<AttentionField> = {}) => {
    const field = fields.find((f) => f.id === id);
    return field ? <AttentionFieldInput key={id} field={{ ...field, ...over }} value={values[id] ?? ""} previous={field.carry ? previousFor(ficha, id) : undefined} readOnly={false} onChange={(k, v) => onChange({ [k]: v })} /> : null;
  };
  // El dolor «antes» que sirve comparar es con el que se fue la última vez.
  const lastPain = ficha.previous?.values[F.painEnd] ?? ficha.previous?.values[F.painStart];
  const canCopy = ficha.previous && Object.keys(copyPrevious(ficha.previous.values)).length > 0;

  return (
    <div className="flex flex-col gap-5">
      {short ? (
        <>
          {ficha.previous ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <span>Sesión anterior: {dayOf(ficha.previous.at)}{lastPain ? ` · dolor ${lastPain}` : ""}</span>
              {canCopy ? <Button size="sm" variant="secondary" icon={Copy} onClick={() => onChange(copyPrevious(ficha.previous!.values))}>Copiar sesión anterior</Button> : null}
            </div>
          ) : null}
          {one(F.painStart, { carry: false })}
          {one(F.techniques)}
          <Exercises value={values[F.exercises] ?? ""} onChange={(v) => onChange({ [F.exercises]: v })} />
          {one(F.tolerance)}
          {one(F.painEnd, { carry: false })}
          <label className="flex flex-col gap-1.5 text-[13.5px] font-medium text-ink">
            {noteRequired(values) ? "Nota: cuenta qué pasó" : "Nota (opcional)"}
            <Textarea rows={2} value={values[F.note] ?? ""} maxLength={2000} onChange={(e) => onChange({ [F.note]: e.target.value })} />
          </label>
          {one(F.next)}
        </>
      ) : (
        <>
          {ficha.type?.blocks.map((b) => (
            <section key={b.id} className="flex flex-col gap-3">
              <h3 className="font-display text-[15px] font-bold text-ink">{b.title}</h3>
              {b.fields.map((f) => one(f.id))}
            </section>
          ))}
          {ficha.type ? NOTE_FORMATS[ficha.type.noteFormat].fields.map((f) => <AttentionFieldInput key={f.id} field={{ id: f.id, label: f.label, kind: "longtext", placeholder: f.placeholder }} value={values[f.id] ?? ""} readOnly={false} onChange={(k, v) => onChange({ [k]: v })} />) : null}
        </>
      )}
      {(tried && missing.length) || error ? <p role="alert" className="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm font-medium text-danger">{error ?? `Falta: ${missing.join(", ")}.`}</p> : null}
      <Button size="lg" loading={busy} onClick={() => (missing.length ? setTried(true) : onClose())}>Terminar sesión</Button>
      <p className="-mt-2 text-center text-xs text-ink-3">Después de terminar no se edita: solo se agregan correcciones.</p>
    </div>
  );
}

export function ClosedView({ ficha, busy, onCorrect }: { ficha: Closed; busy: boolean; onCorrect: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState<string | null>(null);
  const fields: AttentionField[] = ficha.type ? [...ficha.type.blocks.flatMap((b) => b.fields), ...NOTE_FORMATS[ficha.type.noteFormat].fields.map((f) => ({ id: f.id, label: f.label, kind: "longtext" as const }))] : [];
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-2xl bg-accent-soft px-3 py-2.5 text-sm text-ink">Terminada{ficha.closedAt ? ` a las ${hourOf(ficha.closedAt)}` : ""} · {ficha.author}</p>
      <dl className="flex flex-col gap-3">
        {fields.filter((f) => ficha.values[f.id]).map((f) => (
          <div key={f.id}>
            <dt className="text-xs font-medium text-ink-3">{f.label}</dt>
            <dd className="whitespace-pre-line break-words text-sm text-ink">{displayValue(f, ficha.values[f.id])}</dd>
          </div>
        ))}
      </dl>
      {ficha.corrections.map((c) => (
        <div key={c.id} className="rounded-2xl border border-line px-3 py-2 text-sm">
          <p className="text-xs text-ink-3">Corrección · {c.author} · {dayOf(c.at)}, {hourOf(c.at)}</p>
          <p className="whitespace-pre-line break-words text-ink">{c.text}</p>
        </div>
      ))}
      {text === null ? (
        <Button variant="secondary" onClick={() => setText("")}>Agregar corrección</Button>
      ) : (
        <div className="flex flex-col gap-2">
          <Textarea autoFocus rows={3} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} aria-label="Corrección" placeholder="Qué hay que corregir o agregar" />
          <Button loading={busy} disabled={text.trim().length < 3} onClick={async () => (await onCorrect(text)) && setText(null)}>Guardar corrección</Button>
        </div>
      )}
    </div>
  );
}

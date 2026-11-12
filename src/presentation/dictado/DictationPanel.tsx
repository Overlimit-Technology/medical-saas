"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, FileAudio, Mic, ShieldAlert, Sparkles, Square } from "lucide-react";
import type { EvolutionDraftResult } from "@/server/ai/features/evolutionDraft";
import { Badge, Button, Field, Textarea, cn } from "@/presentation/ui";

export type DraftFields = Omit<EvolutionDraftResult["draft"], "camposFaltantes">;

export const DRAFT_SECTIONS: Array<{ key: keyof DraftFields; label: string }> = [
  { key: "motivoConsulta", label: "Motivo de consulta" },
  { key: "anamnesis", label: "Anamnesis" },
  { key: "examenClinico", label: "Examen clínico" },
  { key: "diagnosticoPresuntivo", label: "Diagnóstico (solo si lo dijiste)" },
  { key: "indicaciones", label: "Indicaciones" },
];

const MAX_SECONDS = 120;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Dictado por voz o notas escritas → borrador de evolución. El borrador SIEMPRE se revisa y se
 * puede corregir antes de usarlo: nada se guarda en la ficha sin que el profesional lo pase.
 * Lo que se envía a la IA pasa por `redactSensitive` (RUT, correo, teléfono y, si hay cita,
 * el nombre del paciente). La IA no está disponible en el entorno de pruebas: este código no se probó contra ella.
 */
export default function DictationPanel({
  appointmentId,
  onApply,
}: {
  /** Si el dictado es de una atención: se usa para borrar el nombre del paciente antes de enviar. */
  appointmentId?: string;
  /** Si se pasa, aparece "Pasar a la ficha" con los campos revisados. */
  onApply?: (fields: DraftFields) => void;
}) {
  const [mode, setMode] = useState<"voz" | "texto">("voz");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EvolutionDraftResult | null>(null);
  const [fields, setFields] = useState<DraftFields | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const stopTimer = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };
  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };
  // Al salir mientras se graba, se libera el micrófono.
  useEffect(() => () => {
    stopTimer();
    releaseStream();
  }, []);

  const send = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    setResult(null);
    setFields(null);
    try {
      const res = await fetch(url, { method: "POST", ...init });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo generar el borrador.");
      const r: EvolutionDraftResult = { draft: json.draft, transcript: json.transcript, meta: json.meta };
      setResult(r);
      const { camposFaltantes: _ignored, ...rest } = r.draft;
      void _ignored;
      setFields(rest);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el borrador.");
    } finally {
      setBusy(false);
    }
  };

  const sendAudio = (audio: Blob, name: string) => {
    const form = new FormData();
    form.append("audio", audio, name);
    if (appointmentId) form.append("appointmentId", appointmentId);
    return send("/api/ai/voice-draft", { body: form });
  };

  const start = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Este navegador no deja grabar. Usa Chrome o Edge, sube un audio o escribe tus notas.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        releaseStream();
        if (blob.size > 0) void sendAudio(blob, "dictado.webm");
      };
      rec.start();
      const t0 = Date.now();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSeconds(s);
        if (s >= MAX_SECONDS) stop();
      }, 1000);
    } catch {
      releaseStream();
      setError("No se pudo usar el micrófono. Revisa el permiso del navegador.");
    }
  };

  const stop = () => {
    stopTimer();
    setRecording(false);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  };

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  };

  const allText = fields ? DRAFT_SECTIONS.filter((s) => fields[s.key]).map((s) => `${s.label}:\n${fields[s.key]}`).join("\n\n") : "";
  const missing = result?.draft.camposFaltantes ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>
          <strong>No digas el nombre ni el RUT del paciente.</strong> Si se escapan en el texto, se borran antes de enviarlo. El audio no se guarda.
        </p>
      </div>

      {!fields ? (
        <>
          <div className="flex rounded-full border border-line bg-surface p-1 self-start" role="tablist" aria-label="Cómo dictar">
            {(["voz", "texto"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn("h-8 rounded-full px-4 text-sm font-medium", mode === m ? "bg-accent-strong text-white dark:text-canvas" : "text-ink-2 hover:text-ink")}
              >
                {m === "voz" ? "Dictar" : "Escribir notas"}
              </button>
            ))}
          </div>

          {mode === "voz" ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-8 text-center">
              {recording ? (
                <>
                  <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-danger/10">
                    <span className="absolute inset-0 animate-ping rounded-full bg-danger/20 motion-reduce:animate-none" aria-hidden />
                    <Mic className="h-7 w-7 text-danger" aria-hidden />
                  </span>
                  <p className="font-display text-2xl font-bold tabular-nums text-ink" aria-live="polite">{mmss(seconds)}</p>
                  <Button variant="danger" icon={Square} onClick={stop}>Terminar y armar borrador</Button>
                  <p className="text-xs text-ink-3">Hasta 2 minutos. Se detiene solo al llegar al límite.</p>
                </>
              ) : (
                <>
                  <Button size="lg" icon={Mic} loading={busy} onClick={() => void start()}>{busy ? "Armando borrador…" : "Empezar a dictar"}</Button>
                  <p className="text-sm text-ink-2">Habla como si le contaras la consulta a un colega: motivo, lo que encontraste y qué indicaste.</p>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void sendAudio(f, f.name);
                      e.target.value = "";
                    }}
                  />
                  <Button size="sm" variant="ghost" icon={FileAudio} disabled={busy} onClick={() => fileRef.current?.click()}>O subir un audio</Button>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Field label="Tus notas de la consulta" hint="Mínimo una frase. Sin nombres ni RUT.">
                <Textarea rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Consulta por dolor en molar inferior derecho hace 3 días…" />
              </Field>
              <Button
                icon={Sparkles}
                loading={busy}
                disabled={notes.trim().length < 10}
                onClick={() =>
                  void send("/api/ai/evolution-draft", {
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ notes, appointmentId: appointmentId ?? null }),
                  })
                }
              >
                Armar borrador
              </Button>
            </div>
          )}
          {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent" dot>Borrador para revisar</Badge>
            {result?.meta.simulated ? <Badge tone="warning">Borrador de prueba, sin IA real</Badge> : null}
            {result && result.meta.redactions > 0 ? <Badge tone="neutral">{result.meta.redactions} datos personales borrados</Badge> : null}
          </div>
          <p className="text-sm text-ink-2">Corrige lo que haga falta. La IA no inventa: si algo no lo dijiste, el campo queda vacío.</p>
          {DRAFT_SECTIONS.map((s) => (
            <Field key={s.key} label={s.label} hint={missing.includes(s.key) ? "No se mencionó en el dictado." : undefined}>
              <div className="relative">
                <Textarea
                  rows={s.key === "anamnesis" || s.key === "examenClinico" ? 4 : 2}
                  value={fields[s.key]}
                  onChange={(e) => setFields((f) => (f ? { ...f, [s.key]: e.target.value } : f))}
                />
                {!onApply && fields[s.key] ? (
                  <button
                    type="button"
                    onClick={() => void copy(s.key, fields[s.key])}
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-2 hover:text-ink"
                    aria-label={`Copiar ${s.label}`}
                  >
                    {copied === s.key ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                    {copied === s.key ? "Copiado" : "Copiar"}
                  </button>
                ) : null}
              </div>
            </Field>
          ))}
          {result?.transcript ? (
            <details className="rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-ink-2">
              <summary className="cursor-pointer font-medium text-ink">Lo que se entendió del audio</summary>
              <p className="mt-2 whitespace-pre-wrap">{result.transcript}</p>
            </details>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => { setResult(null); setFields(null); }}>Descartar y dictar de nuevo</Button>
            {onApply ? (
              <Button icon={Check} onClick={() => onApply(fields)}>Pasar a la ficha</Button>
            ) : (
              <Button icon={copied === "todo" ? Check : Copy} onClick={() => void copy("todo", allText)}>{copied === "todo" ? "Copiado" : "Copiar todo"}</Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

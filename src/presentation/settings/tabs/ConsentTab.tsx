"use client";

import { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import type { ConsentSection } from "@/lib/consent/consent";

type State = { version: number; sections: ConsentSection[]; createdAt: string | null; canEdit: boolean };

/** 2.6 · Configuración › Comunicaciones › Consentimiento: la plantilla de Zensya editable por sede, versionada. */
export default function ConsentTab() {
  const [data, setData] = useState<State | null>(null);
  const [draft, setDraft] = useState<ConsentSection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/consent", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: State & { ok: boolean; error?: string }) => {
        if (!j.ok) throw new Error(j.error ?? "No se pudo cargar el consentimiento.");
        setData(j);
        setDraft(j.sections);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const changed = data ? JSON.stringify(draft) !== JSON.stringify(data.sections) : false;

  const publish = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/consent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sections: draft }) });
      const j = (await res.json()) as State & { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? "No se pudo publicar.");
      setData(j);
      setDraft(j.sections);
      setMessage(`Publicada la versión ${j.version}. Las nuevas aceptaciones quedan con esta versión; las anteriores conservan la suya.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo publicar.");
    } finally {
      setSaving(false);
    }
  };

  if (!data) return error ? <p className="text-sm text-rose-700">{error}</p> : <p className="text-sm text-slate-500">Cargando…</p>;

  return (
    <div className="space-y-4" id="consentimiento">
      <section className="zs-glass rounded-[24px] p-5" aria-labelledby="consent-title">
        <h2 id="consent-title" className="flex items-center gap-2 font-display text-[17px] font-bold text-slate-900">
          <ShieldCheck size={18} aria-hidden /> Consentimiento único
        </h2>
        <p className="mt-1 text-[13.5px] text-slate-600">
          El paciente marca una sola casilla obligatoria («Acepto los términos y condiciones y el consentimiento informado») que enlaza a este texto. La publicidad va en otra casilla, opcional y desmarcada (Ley 21.719).
          Versión vigente: <b>{data.version || "plantilla de Zensya"}</b>
          {data.createdAt ? `, desde el ${new Date(data.createdAt).toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })}` : ""}.
        </p>
        <div className="mt-4 space-y-4">
          {draft.map((s, i) => (
            <div key={s.key} className="space-y-1.5">
              <input
                aria-label={`Título de la sección ${i + 1}`}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[14px] font-semibold text-slate-900"
                value={s.title}
                disabled={!data.canEdit}
                maxLength={120}
                onChange={(e) => setDraft((cur) => cur.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
              />
              <textarea
                aria-label={`Texto de la sección ${s.title}`}
                className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13.5px] text-slate-700"
                value={s.body}
                disabled={!data.canEdit}
                maxLength={4000}
                onChange={(e) => setDraft((cur) => cur.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
              />
            </div>
          ))}
        </div>
        {data.canEdit ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={!changed || saving} onClick={() => void publish()} className="inline-flex items-center gap-2 rounded-full bg-[#50C9D5] px-4 py-2 text-[13.5px] font-semibold text-slate-900 disabled:opacity-50">
              {saving ? <Loader2 size={15} className="animate-spin" aria-hidden /> : null} Publicar versión nueva
            </button>
            {changed ? (
              <button type="button" onClick={() => setDraft(data.sections)} className="text-[13px] font-medium text-slate-600 underline underline-offset-2">
                Descartar cambios
              </button>
            ) : null}
          </div>
        ) : (
          <p className="mt-3 text-[12.5px] text-slate-500">Solo Administración puede cambiar el texto.</p>
        )}
        {message ? <p role="status" className="mt-3 text-[13px] text-emerald-700">{message}</p> : null}
        {error ? <p role="alert" className="mt-3 text-[13px] text-rose-700">{error}</p> : null}
      </section>
    </div>
  );
}

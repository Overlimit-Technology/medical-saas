"use client";

import { useCallback, useEffect, useState } from "react";
import { FilePlus2, FileText, History, Lock, Paperclip, PenLine } from "lucide-react";
import { Button, Field, Select, SidePanel, Textarea } from "@/presentation/ui";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import { announceLock } from "@/data/consultations/ConsultationsRepository";
import { reservedText } from "@/lib/clinical/careReasons";

type Fields = Record<string, { before: string; after: string }>;
type Entry = { reserved?: string | null } & (
  | { type: "version"; id: string; at: string; author: string; recordLabel: string; version: number; fields: Fields }
  | { type: "addendum"; id: string; at: string; author: string; recordLabel: string; text: string }
  | { type: "attachment"; id: string; at: string; author: string; recordLabel: string; name: string; mimeType: string; url: string }
);
type Visit = { id: string; startedAt: string; label: string };

const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(new Date(iso));
const short = (v: string) => (v.length > 280 ? `${v.slice(0, 280)}…` : v);

/**
 * PA03 · «Historial de cambios» de la ficha: cada edición con quién, cuándo y qué cambió (antes → después), los
 * correcciones a atenciones firmadas y los adjuntos. Solo personal clínico; el acceso queda registrado.
 */
export default function ClinicalHistoryPanel({ patientId, open, onClose }: { patientId: string; open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Entry[] | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [canAddendum, setCanAddendum] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [visitId, setVisitId] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState<{ url: string; name: string; mimeType: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/clinical-history`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!json?.ok) {
      announceLock(res?.status, json?.code);
      setItems([]);
      setError(json?.error ?? "No se pudo cargar el historial de cambios.");
      return;
    }
    setItems(json.items);
    setVisits(json.visits);
    setCanAddendum(json.canAddendum === true);
    setVisitId((v) => v || json.visits[0]?.id || "");
  }, [patientId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const save = async () => {
    if (!visitId) return setError("Elige la atención.");
    if (text.trim().length < 3) return setError("Escribe la corrección o el dato que falta.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/clinical-visits/${visitId}/addenda`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const json = await res.json().catch(() => null);
      announceLock(res.status, json?.code);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar la corrección.");
      setText("");
      setWriting(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la corrección.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel open={open} onClose={onClose} title="Historial de cambios" description="Quién cambió qué en la ficha, y cuándo. Lo firmado no se modifica: lo que falte se agrega como corrección." width={640}>
      <div className="flex flex-col gap-4">
        {canAddendum && visits.length ? (
          writing ? (
            <div className="rounded-xl border border-line bg-surface-2 p-4">
              <Field label="Atención">
                <Select value={visitId} onChange={setVisitId} ariaLabel="Atención que se corrige" options={visits.map((v) => ({ value: v.id, label: `${when(v.startedAt)} · ${v.label}` }))} />
              </Field>
              <Field label="Qué hay que corregir o agregar" className="mt-3" hint="Queda con tu nombre y la hora. Lo firmado se conserva tal como estaba.">
                <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} />
              </Field>
              <div className="mt-3 flex gap-2">
                <Button size="sm" icon={PenLine} loading={saving} onClick={() => void save()}>Guardar corrección</Button>
                <Button size="sm" variant="secondary" onClick={() => setWriting(false)}>Cancelar</Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" icon={FilePlus2} onClick={() => setWriting(true)} className="self-start">Corregir una atención firmada</Button>
          )
        ) : null}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
        {items === null ? (
          <p className="text-sm text-ink-3">Cargando…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-3">Todavía no hay cambios registrados. Desde ahora, cada edición de la ficha queda aquí.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {items.map((e) => (
              <li key={`${e.type}-${e.id}`} className="rounded-xl border border-line p-3">
                <p className="flex items-center gap-2 text-xs text-ink-3">
                  {e.type === "version" ? <History className="h-3.5 w-3.5" aria-hidden /> : e.type === "addendum" ? <PenLine className="h-3.5 w-3.5" aria-hidden /> : <Paperclip className="h-3.5 w-3.5" aria-hidden />}
                  <span>{when(e.at)} · {e.author}</span>
                </p>
                <p className="mt-1 text-sm font-semibold text-ink">
                  {e.type === "version" ? `${e.recordLabel} · versión ${e.version}` : e.type === "addendum" ? `Corrección · ${e.recordLabel}` : `Adjunto · ${e.recordLabel}`}
                </p>
                {e.reserved ? (
                  <p className="mt-2 flex items-start gap-2 text-sm text-ink-3">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {reservedText(e.reserved)}
                  </p>
                ) : e.type === "version" ? (
                  <dl className="mt-2 flex flex-col gap-2">
                    {Object.entries(e.fields).map(([field, d]) => (
                      <div key={field} className="text-sm">
                        <dt className="font-medium text-ink-2">{field}</dt>
                        <dd className="mt-0.5 grid gap-1 sm:grid-cols-2">
                          <span className="rounded-lg bg-surface-2 px-2 py-1 text-ink-3 line-through decoration-ink-3/50">{d.before ? short(d.before) : "(vacío)"}</span>
                          <span className="rounded-lg bg-surface-2 px-2 py-1 text-ink">{d.after ? short(d.after) : "(vacío)"}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : e.type === "addendum" ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-ink-2">{e.text}</p>
                ) : (
                  <button type="button" onClick={() => setViewing({ url: e.url, name: e.name, mimeType: e.mimeType })} className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-accent-strong hover:underline">
                    <FileText className="h-4 w-4" aria-hidden /> {e.name}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
      <ImageViewerOverlay open={Boolean(viewing)} src={viewing?.url ?? null} title={viewing?.name ?? "Adjunto"} mimeType={viewing?.mimeType} onClose={() => setViewing(null)} />
    </SidePanel>
  );
}

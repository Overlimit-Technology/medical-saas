"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, ImageIcon, Paperclip, Upload } from "lucide-react";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import { formatBytes } from "@/lib/storage/storageLimits";
import { announceLock } from "@/data/consultations/ConsultationsRepository";

type Attachment = { id: string; name: string; mimeType: string; sizeBytes: number; createdAt: string; url: string };

/**
 * PA03 · Adjuntos de la atención (PDF o imágenes de exámenes). Se guardan en privado y se ven dentro de la app.
 */
export default function VisitAttachments({ visitId, readOnly = false }: { visitId: string; readOnly?: boolean }) {
  const [items, setItems] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/clinical-visits/${visitId}/attachments`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (json?.ok) return setItems(json.items);
    announceLock(res?.status, json?.code);
    setError(json?.error ?? "No se pudieron cargar los adjuntos.");
  }, [visitId]);

  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (file: File) => {
    if (file.size > 25 * 1024 * 1024) return setError("El archivo pesa más de 25 MB.");
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", file.name.replace(/\.[a-z0-9]+$/i, ""));
      const res = await fetch(`/api/clinical-visits/${visitId}/attachments`, { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      announceLock(res.status, json?.code);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo adjuntar el archivo.");
      setItems((list) => [...list, json.item]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo adjuntar el archivo.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby={`adj-${visitId}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 id={`adj-${visitId}`} className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Paperclip className="h-4 w-4 text-ink-3" aria-hidden /> Adjuntos de la atención
        </h3>
        {!readOnly ? (
          <>
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" className="sr-only" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink-2 transition hover:border-ink-3 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden /> {busy ? "Subiendo…" : "Adjuntar PDF o imagen"}
            </button>
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {items.length ? (
        <ul className="mt-3 flex flex-col gap-1.5">
          {items.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setViewing(a)} className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm text-ink-2 transition hover:bg-surface-2">
                {a.mimeType === "application/pdf" ? <FileText className="h-4 w-4 shrink-0 text-ink-3" aria-hidden /> : <ImageIcon className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-ink-3">{formatBytes(a.sizeBytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-3">Sin adjuntos. Sube aquí exámenes en PDF o imágenes que traiga el paciente.</p>
      )}
      <ImageViewerOverlay open={Boolean(viewing)} src={viewing?.url ?? null} title={viewing?.name ?? "Adjunto"} mimeType={viewing?.mimeType} onClose={() => setViewing(null)} />
    </section>
  );
}

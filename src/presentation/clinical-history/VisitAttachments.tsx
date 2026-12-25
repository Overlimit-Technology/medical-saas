"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, ImageIcon, Paperclip } from "lucide-react";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import { formatBytes } from "@/lib/storage/storageLimits";
import { announceLock } from "@/data/consultations/ConsultationsRepository";

type Attachment = { id: string; name: string; mimeType: string; sizeBytes: number; createdAt: string; url: string };

/** Archivos que se adjuntaron a la atención antes de que existiera «Imágenes». Solo se muestran si hay. */
export default function VisitAttachments({ visitId }: { visitId: string }) {
  const [items, setItems] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Attachment | null>(null);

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

  // Lo nuevo se guarda en «Imágenes». Esto queda para abrir lo que ya se había adjuntado.
  if (!items.length && !error) return null;

  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby={`adj-${visitId}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 id={`adj-${visitId}`} className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Paperclip className="h-4 w-4 text-ink-3" aria-hidden /> Adjuntos de la atención
        </h3>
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
      ) : null}
      <ImageViewerOverlay open={Boolean(viewing)} src={viewing?.url ?? null} title={viewing?.name ?? "Adjunto"} mimeType={viewing?.mimeType} onClose={() => setViewing(null)} />
    </section>
  );
}

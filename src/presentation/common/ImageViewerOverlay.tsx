"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Minus, Plus, RotateCcw, X } from "lucide-react";

/**
 * PA14 · Visor de estudios dentro de la app (reemplaza abrir el archivo en otra pestaña).
 * Imagen: zoom con botones, rueda o +/-, arrastrar para mover, doble clic para acercar. PDF: visor del navegador
 * incrustado. Esc cierra y el foco vuelve a donde estaba. El archivo llega por la ruta autenticada (sin URL pública).
 */
export default function ImageViewerOverlay({
  open,
  src,
  title,
  mimeType,
  onClose,
  label = "Estudio",
  downloadName,
}: {
  open: boolean;
  src: string | null;
  title: string;
  mimeType?: string | null;
  onClose: () => void;
  /** Qué se está viendo, para el lector de pantalla («Estudio», «Archivo», «Respaldo»…). */
  label?: string;
  /** F-109: con nombre, muestra «Descargar» (reemplaza el «abrir en otra pestaña» para guardar el archivo). */
  downloadName?: string | null;
}) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // PDF y páginas HTML (p. ej. un texto público) van en un marco; lo demás se trata como imagen.
  const isPdf = mimeType === "application/pdf" || mimeType === "text/html";

  const reset = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, []);
  const zoomBy = useCallback((factor: number) => {
    setZoom((z) => {
      const next = Math.min(6, Math.max(1, Math.round(z * factor * 100) / 100));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    reset();
    setFailed(false);
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (!isPdf && (e.key === "+" || e.key === "=")) zoomBy(1.25);
      else if (!isPdf && e.key === "-") zoomBy(0.8);
      else if (!isPdf && e.key === "0") reset();
    };
    window.addEventListener("keydown", onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, src, isPdf, onClose, reset, zoomBy]);

  if (!open || !src || typeof document === "undefined") return null;

  const tool = "grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40";

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${label}: ${title}`} className="fixed inset-0 z-[9500] flex flex-col bg-slate-950/95">
      <div className="flex items-center gap-2 px-4 py-3 text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
        {!isPdf ? (
          <>
            <button type="button" className={tool} onClick={() => zoomBy(0.8)} disabled={zoom <= 1} aria-label="Alejar">
              <Minus className="h-4 w-4" aria-hidden />
            </button>
            <span className="w-12 text-center text-xs tabular-nums text-white/80" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className={tool} onClick={() => zoomBy(1.25)} disabled={zoom >= 6} aria-label="Acercar">
              <Plus className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" className={tool} onClick={reset} disabled={zoom === 1} aria-label="Tamaño original">
              <RotateCcw className="h-4 w-4" aria-hidden />
            </button>
          </>
        ) : null}
        {downloadName ? (
          <a href={src} download={downloadName} className={tool} aria-label={`Descargar ${downloadName}`} title="Descargar">
            <Download className="h-4 w-4" aria-hidden />
          </a>
        ) : null}
        <button ref={closeRef} type="button" className={tool} onClick={onClose} aria-label="Cerrar visor">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div
        className={`relative min-h-0 flex-1 overflow-hidden ${!isPdf && zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom === 1) onClose();
        }}
        onWheel={(e) => {
          if (isPdf) return;
          zoomBy(e.deltaY < 0 ? 1.15 : 0.87);
        }}
        onPointerDown={(e) => {
          if (isPdf || zoom === 1) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        {failed ? (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">No se pudo abrir el archivo. Revisa tu conexión o pide al equipo clínico que lo vuelva a subir.</p>
        ) : isPdf ? (
          <iframe src={src} title={`Documento: ${title}`} className="h-full w-full border-0 bg-white" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={label === "Estudio" ? `Imagen del estudio ${title}` : title}
            draggable={false}
            onError={() => setFailed(true)}
            onDoubleClick={() => (zoom === 1 ? zoomBy(2) : reset())}
            className="absolute inset-0 m-auto max-h-full max-w-full select-none object-contain"
            style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`, transition: drag.current ? "none" : "transform 120ms ease-out" }}
          />
        )}
      </div>
      {!isPdf ? <p className="px-4 pb-3 text-center text-xs text-white/60">Rueda o +/− para acercar · arrastra para mover · Esc para cerrar</p> : null}
    </div>,
    document.body,
  );
}

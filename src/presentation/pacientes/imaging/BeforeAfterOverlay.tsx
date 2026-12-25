"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import Select from "@/presentation/common/Select";
import { chileShortDate } from "@/presentation/shell/format";
import type { ImagingStudy } from "../types";
import { comparableZones } from "./zones";

/**
 * PA14 · «Antes y después»: dos fotos de la misma zona, una sobre otra, con un deslizador para revelar la otra.
 * Superposición dentro de la app (sin pestaña nueva). Esc cierra y el foco vuelve a donde estaba.
 */
export default function BeforeAfterOverlay({ open, items, start, onClose }: { open: boolean; items: ImagingStudy[]; /** Zona con la que parte. */ start?: string | null; onClose: () => void }) {
  const zones = useMemo(() => comparableZones(items), [items]);
  const [zone, setZone] = useState("");
  const photos = useMemo(
    () => items.filter((s) => s.kind === "PHOTO" && s.zone === zone && s.imageUrl).sort((a, b) => a.studiedAt.localeCompare(b.studiedAt)),
    [items, zone],
  );
  const [beforeId, setBeforeId] = useState("");
  const [afterId, setAfterId] = useState("");
  const [pos, setPos] = useState(50);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) setZone((z) => (start && zones.includes(start) ? start : z && zones.includes(z) ? z : zones[0] ?? ""));
  }, [open, zones, start]);
  useEffect(() => {
    setBeforeId(photos[0]?.id ?? "");
    setAfterId(photos[photos.length - 1]?.id ?? "");
    setPos(50);
  }, [photos]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  const before = photos.find((p) => p.id === beforeId);
  const after = photos.find((p) => p.id === afterId);
  const option = (p: ImagingStudy) => ({ value: p.id, label: `${chileShortDate(p.studiedAt)} · ${p.studyName}` });

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Comparar fotos antes y después" className="fixed inset-0 z-[9500] flex flex-col bg-slate-950/95 text-white">
      <div className="flex flex-wrap items-end gap-3 px-4 py-3">
        <p className="mr-auto text-sm font-semibold">Antes y después</p>
        <label className="w-48 text-xs text-white/70">
          Zona
          <Select value={zone} onChange={setZone} ariaLabel="Zona" options={zones.map((z) => ({ value: z, label: z }))} />
        </label>
        <label className="w-60 text-xs text-white/70">
          Antes
          <Select value={beforeId} onChange={setBeforeId} ariaLabel="Foto de antes" options={photos.map(option)} />
        </label>
        <label className="w-60 text-xs text-white/70">
          Después
          <Select value={afterId} onChange={setAfterId} ariaLabel="Foto de después" options={photos.map(option)} />
        </label>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar comparación"
          className="grid h-9 w-9 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 select-none overflow-hidden">
        {before && after ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={after.imageUrl!} alt={`Después: ${after.studyName}`} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={before.imageUrl!}
              alt={`Antes: ${before.studyName}`}
              draggable={false}
              className="absolute inset-0 h-full w-full bg-slate-950 object-contain"
              style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
            />
            <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${pos}%` }} aria-hidden />
            <span className="absolute left-4 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs">Antes · {chileShortDate(before.studiedAt)}</span>
            <span className="absolute right-4 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs">Después · {chileShortDate(after.studiedAt)}</span>
          </>
        ) : (
          <p className="absolute inset-0 grid place-items-center text-sm text-white/70">Elige dos fotos de la misma zona.</p>
        )}
      </div>
      <div className="px-4 pb-4 pt-2">
        <input
          type="range"
          min={0}
          max={100}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          aria-label="Deslizador antes y después"
          className="w-full accent-white"
        />
        <p className="text-center text-xs text-white/60">Mueve el deslizador (o usa las flechas) para ver más de una u otra · Esc para cerrar</p>
      </div>
    </div>,
    document.body,
  );
}

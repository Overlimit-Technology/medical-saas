"use client";

import { useMemo, useState } from "react";
import { Columns2, FileImage, FileText, ScanLine } from "lucide-react";
import { Badge, Button, Chip } from "@/presentation/ui";
import { chileShortDate } from "@/presentation/shell/format";
import type { ImagingStudy } from "../types";
import { comparableZones } from "./zones";

type Filter = "ALL" | "PHOTO" | "XRAY" | "EXAM_PDF" | "DICOM";
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "ALL", label: "Todos" },
  { key: "PHOTO", label: "Fotos clínicas" },
  { key: "XRAY", label: "Radiografías" },
  { key: "EXAM_PDF", label: "Exámenes PDF" },
  { key: "DICOM", label: "DICOM" },
];
export const KIND_LABEL: Record<string, string> = { PHOTO: "Foto clínica", XRAY: "Radiografía", EXAM_PDF: "Examen PDF", DICOM: "DICOM" };


/**
 * PA14 · Estudios del paciente por fecha, con filtro por tipo y miniaturas (las imágenes llegan por la ruta
 * autenticada; sin permiso clínico solo se ve la lista, sin imagen).
 */
export default function ImagingGallery({
  items,
  restricted,
  onOpen,
  onCompare,
}: {
  items: ImagingStudy[];
  restricted: boolean;
  onOpen: (s: ImagingStudy) => void;
  onCompare: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: items.length };
    for (const s of items) c[s.kind ?? "XRAY"] = (c[s.kind ?? "XRAY"] ?? 0) + 1;
    return c;
  }, [items]);
  const shown = filter === "ALL" ? items : items.filter((s) => (s.kind ?? "XRAY") === filter);
  const canCompare = !restricted && comparableZones(items).length > 0;

  return (
    <div className="px-5 pb-5 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.filter((f) => f.key === "ALL" || counts[f.key]).map((f) => (
          <Chip key={f.key} label={f.label} count={counts[f.key] ?? 0} selected={filter === f.key} onClick={() => setFilter(f.key)} />
        ))}
        {canCompare ? (
          <Button size="sm" variant="secondary" icon={Columns2} className="ml-auto" onClick={onCompare}>
            Comparar antes y después
          </Button>
        ) : null}
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((s) => {
          const isImage = Boolean(s.imageUrl) && s.mimeType !== "application/pdf";
          const Icon = s.kind === "DICOM" ? ScanLine : s.mimeType === "application/pdf" || s.kind === "EXAM_PDF" ? FileText : FileImage;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onOpen(s)}
                disabled={restricted}
                className="group flex w-full flex-col overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-ink-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:hover:border-line"
                aria-label={`${s.studyName}, ${KIND_LABEL[s.kind ?? "XRAY"]}, ${chileShortDate(s.studiedAt)}`}
              >
                <div className="relative grid aspect-[4/3] place-items-center bg-surface-2">
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.imageUrl!} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  ) : (
                    <Icon className="h-8 w-8 text-ink-3" aria-hidden />
                  )}
                  <span className="absolute left-2 top-2">
                    <Badge tone={s.status === "completado" ? "success" : "warning"}>{s.status === "completado" ? "Listo" : "Pendiente"}</Badge>
                  </span>
                </div>
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold text-ink">{s.studyName}</p>
                  <p className="truncate text-xs text-ink-3">
                    {chileShortDate(s.studiedAt)} · {KIND_LABEL[s.kind ?? "XRAY"]}
                    {s.dicom ? ` · ${s.dicom.modalities.join(", ") || "—"} · ${s.dicom.seriesCount} ${s.dicom.seriesCount === 1 ? "serie" : "series"} · ${s.dicom.instanceCount} imágenes` : ""}
                    {s.zone ? ` · ${s.zone}` : ""}
                  </p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

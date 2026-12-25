"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Columns2, Copy, FileImage, FileText, Loader2, Lock, ScanLine, Undo2, Upload, UserX } from "lucide-react";
import { announceLock } from "@/data/consultations/ConsultationsRepository";
import type { FichaPatient } from "@/lib/imaging/dicomMatch";
import { imageTypeName, studyTitle } from "@/lib/imaging/modality";
import type { StorageUsage } from "@/lib/storage/storageLimits";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { chileShortDate } from "@/presentation/shell/format";
import { StorageUsageBar } from "@/presentation/storage/StorageUsageBar";
import { Badge, Button, Chip, EmptyState, ErrorState, MoreMenu, Skeleton, cn, useToast } from "@/presentation/ui";
import { ui } from "@/presentation/consultation/consultation.ui";
import type { ImagingStudy } from "../types";
import BeforeAfterOverlay from "./BeforeAfterOverlay";
import type { ViewerStudy } from "./dicom/DicomViewer";
import { filesFromDataTransfer, type SourceFile } from "./dicom/dicomScan";
import { fetchStudy, removeImage } from "./openStudy";
import PictureViewer from "./PictureViewer";
import UploadImagesPanel from "./UploadImagesPanel";
import { comparableZones } from "./zones";

// El visor de estudios pesa: se baja solo cuando se abre uno.
const DicomViewer = dynamic(() => import("./dicom/DicomViewer"), { ssr: false });

type Data = { items: ImagingStudy[]; restricted: boolean; may: { edit: boolean; export: boolean; share: boolean } };
const EMPTY: Data = { items: [], restricted: true, may: { edit: false, export: false, share: false } };
const PAGE = 24;
const TO_READ = "Por leer";

export const titleOf = (s: ImagingStudy) => (s.kind === "DICOM" ? studyTitle(s.studyName, s.dicom?.modalities) : s.studyName);
/** Familia para filtrar: una radiografía en JPG y una del CD van juntas. */
const familyOf = (s: ImagingStudy) => (s.kind === "PHOTO" ? "Fotos" : s.kind === "EXAM_PDF" ? "Exámenes en PDF" : s.kind === "DICOM" ? imageTypeName(s) : "Radiografía");
/** Nadie ha escrito qué se ve. Las fotos clínicas no se «leen». */
const toRead = (s: ImagingStudy) => s.kind !== "PHOTO" && !s.reading && (s.kind === "DICOM" || s.status !== "completado");

/**
 * Todas las imágenes de una persona en un solo lugar: el CD del centro de imágenes, fotos, radiografías en JPG y
 * exámenes en PDF. Un toque abre la imagen. La usan la ficha (tarjetas) y la consulta (`compact`, una lista corta).
 */
export default function PatientImages({
  patient,
  readOnly = false,
  plans = [],
  links,
  visitId,
  compact = false,
  title,
  heading,
  onLoaded,
}: {
  patient: FichaPatient & { id: string };
  /** Solo mirar, aunque la persona pueda subir. */
  readOnly?: boolean;
  plans?: Array<{ id: string; name: string }>;
  /** Cita y atención desde donde se sube. */
  links?: { appointmentId?: string | null; clinicalVisitId?: string | null };
  /** Solo las que se agregaron en esta atención. */
  visitId?: string;
  compact?: boolean;
  /** Con título va en su propia tarjeta. */
  title?: string;
  /** Encabezado de la pestaña, con los botones al lado. */
  heading?: { title: string; description: string };
  onLoaded?: (count: number) => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<Data>(EMPTY);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [storage, setStorage] = useState<StorageUsage | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(compact ? 6 : PAGE);
  const [uploading, setUploading] = useState(false);
  const [incoming, setIncoming] = useState<SourceFile[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [study, setStudy] = useState<{ row: ImagingStudy; study: ViewerStudy } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [comparing, setComparing] = useState<string | null>(null);
  const asked = useRef(new Set<string>());
  const firstName = patient.firstName.trim().split(/\s+/)[0] || "esta persona";
  const name = [patient.firstName, patient.lastName, patient.secondLastName ?? ""].join(" ").replace(/\s+/g, " ").trim();
  const loadedRef = useRef(onLoaded);
  loadedRef.current = onLoaded;

  const load = useCallback(async () => {
    const res = await fetch(`/api/patients/${patient.id}/imaging`, { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok || !body?.ok) {
      announceLock(res?.status, body?.code);
      setError(body?.error ?? null);
      return setStatus((s) => (s === "ready" ? s : "error"));
    }
    const items = (body.items as ImagingStudy[]).filter((s) => !visitId || s.clinicalVisitId === visitId);
    setData({ items, restricted: body.restricted !== false, may: body.may ?? EMPTY.may });
    setStatus("ready");
    loadedRef.current?.(items.length);
  }, [patient.id, visitId]);
  const canEdit = data.may.edit && !readOnly;
  const loadStorage = useCallback(async () => {
    if (!canEdit) return;
    const body = await fetch("/api/storage/usage", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (body?.ok) setStorage(body.usage);
  }, [canEdit]);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, again);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, again);
  }, [load]);
  useEffect(() => void loadStorage(), [loadStorage]);

  const { items, restricted } = data;
  const families = useMemo(() => {
    const count = new Map<string, number>();
    if (!restricted && items.some(toRead)) count.set(TO_READ, items.filter(toRead).length);
    for (const s of items) count.set(familyOf(s), (count.get(familyOf(s)) ?? 0) + 1);
    return Array.from(count.entries());
  }, [items, restricted]);
  const filtered = filter ? items.filter((s) => (filter === TO_READ ? toRead(s) : familyOf(s) === filter)) : items;
  const shown = filtered.slice(0, limit);
  const zones = useMemo(() => comparableZones(items), [items]);
  const usedZones = useMemo(() => Array.from(new Set(items.map((s) => s.zone).filter((z): z is string => Boolean(z)))), [items]);
  const flat = filtered.filter((s) => !s.imagingStudyId && s.imageUrl);
  const at = viewing ? flat.findIndex((s) => s.id === viewing) : -1;
  const picture = at >= 0 ? flat[at] : null;

  // Miniaturas de lo que se ve, en un solo pedido.
  const wanted = shown.map((s) => s.id).join(",");
  useEffect(() => {
    if (restricted || !wanted) return;
    const ids = wanted.split(",").filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    for (const id of ids) asked.current.add(id);
    for (let i = 0; i < ids.length; i += PAGE) {
      fetch(`/api/patients/${patient.id}/imaging/thumbs?ids=${ids.slice(i, i + PAGE).join(",")}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => j?.ok && setThumbs((t) => ({ ...t, ...j.items })))
        .catch(() => undefined);
    }
  }, [wanted, restricted, patient.id]);

  const open = async (s: ImagingStudy) => {
    if (restricted) return;
    if (!s.imagingStudyId) {
      if (s.imageUrl) return setViewing(s.id);
      return toast({ tone: "info", message: "Se anotó sin archivo: no hay nada que abrir." });
    }
    setOpening(s.id);
    try {
      setStudy({ row: s, study: await fetchStudy(s.imagingStudyId) });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo abrir el estudio." });
    } finally {
      setOpening(null);
    }
  };

  const remove = async (s: ImagingStudy, reason: string) => {
    await removeImage(patient.id, s.id, reason);
    setStudy(null);
    setViewing(null);
    void load();
    toast({
      tone: "success",
      message: `«${titleOf(s)}» ya no está en la ficha.`,
      action: {
        label: "Deshacer",
        onClick: () =>
          void removeImage(patient.id, s.id, null)
            .then(load)
            .catch((e) => toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo devolver." })),
      },
    });
  };
  const removeFromCard = (s: ImagingStudy, reason: string) => void remove(s, reason).catch((e) => toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo quitar." }));

  const freeBytes = storage && storage.limitBytes > 0 ? Math.max(0, storage.limitBytes - storage.usedBytes - storage.reservedBytes) : null;
  const upload = !canEdit ? null : compact ? (
    <button type="button" onClick={() => setUploading(true)} className={ui.soft}>
      <Upload size={14} aria-hidden /> Subir
    </button>
  ) : (
    <Button size="sm" icon={Upload} onClick={() => setUploading(true)}>
      Subir imágenes
    </Button>
  );

  const compare =
    zones.length && !restricted ? (
      compact ? (
        <button type="button" onClick={() => setComparing(zones[0])} className={ui.soft}>
          <Columns2 size={14} aria-hidden /> Antes y después
        </button>
      ) : (
        <Button size="sm" variant="secondary" icon={Columns2} onClick={() => setComparing(zones[0])}>
          Antes y después
        </Button>
      )
    ) : null;
  const filters = !compact && items.length > 4 && families.length > 1;

  const meta = (s: ImagingStudy) => [familyOf(s) === "Fotos" ? "Foto" : imageTypeName(s), chileShortDate(s.studiedAt), s.dicom && s.dicom.instanceCount > 1 ? `${s.dicom.instanceCount} imágenes` : null].filter((x) => x && x !== titleOf(s)).join(" · ");
  const cover = (s: ImagingStudy) => {
    const isFile = !s.imagingStudyId && s.imageUrl && s.mimeType !== "application/pdf";
    const src = thumbs[s.id] ?? (isFile && asked.current.has(s.id) ? s.imageUrl : null);
    const Icon = s.kind === "DICOM" ? ScanLine : s.mimeType === "application/pdf" || s.kind === "EXAM_PDF" ? FileText : FileImage;
    const photo = s.kind === "PHOTO";
    return (
      <span className={cn("absolute inset-0 grid place-items-center", photo || !src ? "bg-surface-2" : "bg-black")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura privada en base64 */}
        {src ? <img src={src} alt="" loading="lazy" decoding="async" className={cn("absolute inset-0 h-full w-full", photo ? "object-cover" : "object-contain")} /> : <Icon className={cn("text-ink-3", compact ? "h-5 w-5" : "h-9 w-9")} aria-hidden />}
        {opening === s.id ? (
          <span className="absolute inset-0 grid place-items-center bg-black/60">
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden />
          </span>
        ) : null}
      </span>
    );
  };

  // En una atención firmada, sin imágenes no hay nada que mostrar.
  if (visitId && !items.length) return null;

  return (
    <div
      className={cn("relative", title && "rounded-2xl border border-line bg-surface p-4", dragging && "rounded-2xl outline-dashed outline-2 outline-offset-4 outline-[var(--accent)]")}
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setDragging(false);
        void filesFromDataTransfer(e.dataTransfer.items).then((files) => {
          if (!files.length) return;
          setIncoming(files);
          setUploading(true);
        });
      }}
    >
      {heading ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <h3 className="font-display text-lg font-bold leading-snug tracking-[-0.3px] text-ink">{heading.title}</h3>
            <p className="mt-0.5 text-sm text-ink-2">{heading.description}</p>
          </div>
          {items.length ? (
            <div className="flex flex-wrap gap-2">
              {compare}
              {upload}
            </div>
          ) : null}
        </div>
      ) : null}
      {(items.length || compact) && (!heading || filters) ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {title ? <h3 className={cn("mr-auto", compact ? ui.cardTitle : "text-sm font-semibold text-ink")}>{title}</h3> : null}
          {filters ? (
            <>
              <Chip label="Todas" count={items.length} selected={!filter} onClick={() => setFilter(null)} />
              {families.map(([f, n]) => (
                <Chip key={f} label={f} count={n} selected={filter === f} onClick={() => setFilter(filter === f ? null : f)} />
              ))}
            </>
          ) : null}
          {heading ? null : (
            <div className={cn("flex flex-wrap gap-2", !compact && "ml-auto")}>
              {compare}
              {upload}
            </div>
          )}
        </div>
      ) : null}
      {canEdit && storage && storage.level >= 80 ? (
        <div className="mb-3">
          <StorageUsageBar usage={storage} compact />
        </div>
      ) : null}

      {status === "loading" ? (
        <div className={compact ? "space-y-2" : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"} aria-busy="true" aria-label="Cargando imágenes">
          {Array.from({ length: compact ? 2 : 4 }, (_, i) => (
            <Skeleton key={i} className={compact ? "h-14 rounded-xl" : "aspect-[4/3] rounded-2xl"} />
          ))}
        </div>
      ) : status === "error" ? (
        <ErrorState compact title="No pudimos cargar las imágenes" description={error ?? undefined} onRetry={() => { setStatus("loading"); void load(); }} />
      ) : items.length === 0 ? (
        compact ? (
          <p className="text-sm text-ink-3">{firstName} no tiene imágenes ni exámenes guardados.</p>
        ) : (
          <EmptyState
            compact
            icon={FileImage}
            title="Todavía no hay imágenes"
            description={canEdit ? "Sube el CD del centro de imágenes, fotos, radiografías o exámenes en PDF. También puedes soltarlos aquí." : "Aquí aparecerán sus radiografías, fotos y exámenes en PDF."}
            action={upload ?? undefined}
          />
        )
      ) : (
        <>
          {restricted ? (
            <p className="mb-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <Lock className="h-4 w-4 shrink-0" aria-hidden /> Ves la lista. Las imágenes las abre quien atiende a {firstName}.
            </p>
          ) : null}
          {compact ? (
            <ul className="flex flex-col gap-1.5">
              {shown.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    disabled={restricted}
                    onClick={() => void open(s)}
                    className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:hover:bg-transparent"
                  >
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg">{cover(s)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{titleOf(s)}</span>
                      <span className="block truncate text-xs text-ink-3">{meta(s)}</span>
                      {s.reading ? <span className="block truncate text-xs text-ink-2">{s.reading.text}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((s) => (
                <li key={s.id} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => void open(s)}
                    disabled={restricted}
                    className="group flex w-full flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left transition hover:border-ink-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:hover:border-line"
                  >
                    <span className="relative block aspect-[4/3] w-full">
                      {cover(s)}
                      {!restricted && toRead(s) ? (
                        <span className="absolute left-2 top-2">
                          <Badge tone="warning">{TO_READ}</Badge>
                        </span>
                      ) : null}
                    </span>
                    <span className="block px-3 py-2.5">
                      <span className="line-clamp-2 text-sm font-semibold text-ink">{titleOf(s)}</span>
                      <span className="mt-0.5 block text-xs text-ink-3">{meta(s)}</span>
                      {s.reading ? <span className="mt-1.5 line-clamp-2 text-xs text-ink-2">{s.reading.text}</span> : null}
                      {s.shared ? <span className="mt-1.5 block text-xs font-medium text-accent-strong">{firstName} lo ve en su portal</span> : null}
                    </span>
                  </button>
                  {restricted && canEdit && s.mine ? (
                    <MoreMenu
                      label="Quitar"
                      className="mt-1"
                      items={[
                        { label: "Es de otra persona", icon: UserX, onClick: () => removeFromCard(s, "Es de otra persona") },
                        { label: "Está repetida", icon: Copy, onClick: () => removeFromCard(s, "Está repetida") },
                        { label: "Se subió por error", icon: Undo2, onClick: () => removeFromCard(s, "Se subió por error") },
                      ]}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {filtered.length > shown.length ? (
            <Button size="sm" variant="ghost" className="mt-3" onClick={() => setLimit((n) => n + PAGE)}>
              Ver {Math.min(PAGE, filtered.length - shown.length)} más
            </Button>
          ) : null}
        </>
      )}

      {canEdit ? (
        <UploadImagesPanel
          open={uploading}
          patient={patient}
          plans={plans}
          zones={usedZones}
          links={links}
          freeBytes={freeBytes}
          canShare={data.may.share}
          incoming={incoming}
          onIncoming={() => setIncoming(null)}
          onClose={() => setUploading(false)}
          onSaved={(n) => {
            toast({ tone: "success", message: n === 1 ? "Guardado en la ficha." : `Se guardaron ${n} en la ficha.` });
            void load();
            void loadStorage();
          }}
        />
      ) : null}
      {study ? (
        <DicomViewer
          study={study.study}
          onClose={() => {
            // Si el estudio no tenía miniatura, el visor la acaba de dibujar.
            if (!thumbs[study.row.id]) asked.current.delete(study.row.id);
            setStudy(null);
            void load();
          }}
          onChanged={() => void load()}
          onRemove={canEdit ? (reason) => remove(study.row, reason) : undefined}
        />
      ) : null}
      {picture ? (
        <PictureViewer
          patient={{ id: patient.id, name }}
          item={picture}
          position={{ index: at, total: flat.length }}
          onMove={(step) => setViewing(flat[(at + step + flat.length) % flat.length].id)}
          canExport={data.may.export}
          canShare={data.may.share && !readOnly}
          onCompare={
            picture.kind === "PHOTO" && picture.zone && zones.includes(picture.zone)
              ? () => {
                  setComparing(picture.zone!);
                  setViewing(null);
                }
              : undefined
          }
          onRemove={canEdit ? (reason) => remove(picture, reason) : undefined}
          onChanged={() => void load()}
          onClose={() => setViewing(null)}
        />
      ) : null}
      <BeforeAfterOverlay open={comparing !== null} items={items} start={comparing} onClose={() => setComparing(null)} />
    </div>
  );
}

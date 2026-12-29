"use client";

import { AlertTriangle, CheckCircle2, FileText, ScanLine, X } from "lucide-react";
import { dicomDateToIso, dicomNameToDisplay } from "@/lib/imaging/dicomHeader";
import type { MatchDetail } from "@/lib/imaging/dicomMatch";
import { studyTitle, studyTypeName } from "@/lib/imaging/modality";
import { Button, Chip, DateField, Field, IconButton, Input, cn } from "@/presentation/ui";
import { formatBytes, type ScannedPatient, type ScannedStudy, type SourceFile } from "./dicom/dicomScan";

/** Tarjetas de lo que se va a guardar: un estudio del CD, una foto o un PDF. Cada una pide lo mínimo. */

export type Report = { key: string; on: boolean; file: SourceFile; name: string };
type Common = { key: string; /** Se va a guardar. */ on: boolean; error?: string | null };
export type StudyItem = Common & {
  type: "study";
  group: ScannedPatient;
  study: ScannedStudy;
  match: MatchDetail;
  /** Por qué es de esta persona aunque el archivo diga otra cosa. */
  reason: string;
  thumb: string | null;
  source: "FOLDER" | "ZIP" | "DRAG_DROP" | "FILES";
  reports: Report[];
};
export type PictureItem = Common & { type: "picture"; blob: Blob; thumb: string | null; kind: "PHOTO" | "XRAY"; zone: string; name: string; date: string };
export type PdfItem = Common & { type: "pdf"; file: SourceFile; name: string; date: string };
export type UploadItem = StudyItem | PictureItem | PdfItem;

/** Zonas para partir: con las mismas palabras en cada control se puede comparar antes y después. */
export const COMMON_ZONES = ["Rostro de frente", "Perfil derecho", "Perfil izquierdo", "Cuerpo de frente", "Cuerpo de lado", "Espalda"];
export const REASON_MIN = 10;
const REASONS = ["El centro escribió mal el nombre", "Lo registraron con su pasaporte", "El archivo no trae sus datos"];

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const imagesText = (n: number) => (n === 1 ? "1 imagen" : `${n.toLocaleString("es-CL")} imágenes`);

/** «mismo RUT y nombre parecido»: en qué coincide el archivo con la ficha. */
export function matchReasons(m: MatchDetail): string {
  const same = [
    m.rut === "match" ? "mismo RUT" : null,
    m.name === "full" ? "mismo nombre" : m.name === "partial" ? "nombre parecido" : null,
    m.birthDate === "match" ? "misma fecha de nacimiento" : null,
  ].filter((x): x is string => Boolean(x));
  return same.length > 1 ? `${same.slice(0, -1).join(", ")} y ${same[same.length - 1]}` : same[0] ?? "";
}

function Shell({ thumb, icon: Icon, dark, children, onRemove, removeLabel, error, off }: { thumb: string | null; icon: typeof FileText; dark?: boolean; children: React.ReactNode; onRemove?: () => void; removeLabel: string; error?: string | null; off?: boolean }) {
  return (
    <li className={cn("rounded-2xl border bg-surface p-3", error ? "border-danger" : "border-line")}>
      <div className="flex gap-3">
        <span className={cn("relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl max-sm:h-20 max-sm:w-20", dark ? "bg-black" : "bg-surface-2", off && "opacity-60")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura dibujada en este equipo */}
          {thumb ? <img src={thumb} alt="" className={cn("absolute inset-0 h-full w-full", dark ? "object-contain" : "object-cover")} /> : <Icon className={cn("h-8 w-8", dark ? "text-white/40" : "text-ink-3")} aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">{children}</div>
        {onRemove ? <IconButton icon={X} size="sm" label={removeLabel} onClick={onRemove} className="-mr-1 -mt-1 shrink-0" /> : null}
      </div>
      {error ? (
        <p role="alert" className="mt-2 flex items-start gap-2 text-sm text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
        </p>
      ) : null}
    </li>
  );
}

export function StudyCard({ item, firstName, disabled, onChange, onRemove }: { item: StudyItem; firstName: string; disabled: boolean; onChange: (patch: Partial<StudyItem>) => void; onRemove: () => void }) {
  const { study, group, match } = item;
  const title = studyTitle(study.description, study.modalities);
  const type = studyTypeName(study.modalities);
  const date = dicomDateToIso(study.date);
  const owner = dicomNameToDisplay(group.patient.name);
  const reasons = matchReasons(match);
  const report = item.reports.filter((r) => r.on).length;

  return (
    <Shell thumb={item.thumb} icon={ScanLine} dark onRemove={disabled ? undefined : onRemove} removeLabel={`No guardar ${title}`} error={item.error} off={!item.on}>
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-sm text-ink-2">{[type === title ? null : type, date ? day(date) : "Sin fecha", imagesText(study.instanceCount), formatBytes(study.totalBytes)].filter(Boolean).join(" · ")}</p>
      {study.institution ? <p className="truncate text-sm text-ink-3">{study.institution}</p> : null}

      {match.level === "ok" ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
          <span className="text-ink-3">
            <b className="font-medium text-success">Es de {firstName}</b>
            {reasons ? ` · ${reasons}` : ""}
          </span>
        </p>
      ) : (
        <div className={cn("mt-2 rounded-xl px-3 py-2.5 text-sm", item.on ? "bg-success-soft" : match.level === "warn" ? "bg-warning-soft" : "bg-danger-soft")}>
          <p className="text-ink">
            {owner ? <>Viene a nombre de <b className="font-semibold">{owner}</b>{match.rut === "mismatch" ? ", con otro RUT" : ""}.</> : "El archivo no trae el nombre de la persona."}{" "}
            {match.level === "warn" ? `${reasons ? `Coincide: ${reasons}. ` : ""}Confirma que sea de ${firstName}.` : item.on ? "" : `No parece ser de ${firstName}.`}
          </p>
          {item.on && match.level === "block" ? (
            <div className="mt-2">
              <Field label="¿Por qué viene con otros datos?" hint="Queda anotado en el historial.">
                <Input value={item.reason} maxLength={200} disabled={disabled} onChange={(e) => onChange({ reason: e.target.value })} />
              </Field>
              {item.reason.trim().length < REASON_MIN ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {REASONS.map((r) => (
                    <Chip key={r} label={r} onClick={() => onChange({ reason: r })} />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {!disabled ? (
            <Button size="sm" variant={item.on ? "ghost" : "secondary"} className="mt-2" onClick={() => onChange({ on: !item.on })}>
              {item.on ? `No es de ${firstName}` : match.level === "warn" ? `Sí, es de ${firstName}` : `Es de ${firstName} igual`}
            </Button>
          ) : null}
        </div>
      )}

      {item.reports.map((r) => (
        <label key={r.key} className="mt-2 flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={r.on} disabled={disabled} onChange={(e) => onChange({ reports: item.reports.map((x) => (x.key === r.key ? { ...x, on: e.target.checked } : x)) })} className="h-5 w-5 shrink-0 accent-[var(--accent)]" />
          <span className="min-w-0 truncate">{r.on || report === 0 ? "Con su informe" : "También venía"}: {r.name}</span>
        </label>
      ))}
    </Shell>
  );
}

export function PictureCard({ item, zones, today, disabled, onChange, onRemove }: { item: PictureItem; zones: string[]; today: string; disabled: boolean; onChange: (patch: Partial<PictureItem>) => void; onRemove: () => void }) {
  const photo = item.kind === "PHOTO";
  const ideas = Array.from(new Set([...zones, ...COMMON_ZONES])).slice(0, 6);
  return (
    <Shell thumb={item.thumb} icon={FileText} dark={!photo} onRemove={disabled ? undefined : onRemove} removeLabel="No guardar esta imagen" error={item.error}>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Qué es">
        <Chip label="Foto" selected={photo} onClick={() => !disabled && onChange({ kind: "PHOTO" })} className="h-9 px-3.5" />
        <Chip label="Radiografía o examen" selected={!photo} onClick={() => !disabled && onChange({ kind: "XRAY" })} className="h-9 px-3.5" />
      </div>
      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-[1fr_212px]">
        {photo ? (
          <Field label="Zona">
            <Input value={item.zone} disabled={disabled} maxLength={60} placeholder="Elige o escribe" onChange={(e) => onChange({ zone: e.target.value })} />
          </Field>
        ) : (
          <Field label="Qué es">
            <Input value={item.name} disabled={disabled} maxLength={80} placeholder="Radiografía de rodilla" onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
        )}
        <Field label="Fecha">
          <DateField value={item.date} max={today} allowClear={false} disabled={disabled} onChange={(v) => onChange({ date: v || today })} />
        </Field>
      </div>
      {photo && !item.zone.trim() && !disabled ? (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Zonas">
          {ideas.map((z) => (
            <Chip key={z} label={z} onClick={() => onChange({ zone: z })} className="h-9 px-3.5" />
          ))}
        </div>
      ) : null}
    </Shell>
  );
}

export function PdfCard({ item, today, disabled, onChange, onRemove }: { item: PdfItem; today: string; disabled: boolean; onChange: (patch: Partial<PdfItem>) => void; onRemove: () => void }) {
  return (
    <Shell thumb={null} icon={FileText} onRemove={disabled ? undefined : onRemove} removeLabel={`No guardar ${item.name || "este PDF"}`} error={item.error}>
      <p className="truncate text-sm text-ink-3">Examen en PDF · {formatBytes(item.file.size)}</p>
      <div className="mt-1.5 grid gap-2.5 sm:grid-cols-[1fr_212px]">
        <Field label="Qué examen es">
          <Input value={item.name} disabled={disabled} maxLength={80} placeholder="Hemograma" onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field label="Fecha">
          <DateField value={item.date} max={today} allowClear={false} disabled={disabled} onChange={(v) => onChange({ date: v || today })} />
        </Field>
      </div>
    </Shell>
  );
}

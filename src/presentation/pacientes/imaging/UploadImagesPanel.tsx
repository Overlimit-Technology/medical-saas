"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, ChevronDown, Disc3, FileUp, Loader2, ShieldCheck, Upload } from "lucide-react";
import { chileDateString } from "@/lib/chileTime";
import { dicomDateToIso } from "@/lib/imaging/dicomHeader";
import { scorePatientMatch, type FichaPatient } from "@/lib/imaging/dicomMatch";
import { studyTitle } from "@/lib/imaging/modality";
import { cameraNotes, closestPath, looksLikeManual, nameFromFile } from "@/lib/imaging/picture";
import { LinkIfAllowed } from "@/presentation/shell/LinkIfAllowed";
import { PlanUpsellCard, useFeature } from "@/presentation/plans/PlanGate";
import { Button, Field, Input, ProgressBar, Select, SidePanel, Switch, Textarea, cn } from "@/presentation/ui";
import { drawFileThumb } from "./dicom/cornerstone";
import { expandZips, filesFromDataTransfer, filesFromDirectoryHandle, formatBytes, fromFile, scanFiles, type ScannedStudy, type SourceFile } from "./dicom/dicomScan";
import { importStudy } from "./dicom/dicomUpload";
import { UploadError, preparePicture, saveToFile, uploadFile } from "./pictureFile";
import { PdfCard, PictureCard, REASON_MIN, StudyCard, type PdfItem, type PictureItem, type StudyItem, type UploadItem } from "./UploadCards";

type Source = StudyItem["source"];
/** Fotos por vez: más que esto llena la memoria de un celular. */
const MAX_PICTURES = 40;
const HEIC_HELP = "viene en un formato del iPhone que este navegador no abre. En el iPhone, entra a Ajustes, Cámara, Formatos y elige «Más compatible». O mándala por WhatsApp y súbela desde ahí.";

const fileName = (path: string) => path.split("/").pop() || path;

/** La imagen que mejor muestra el estudio: la del medio de la serie más larga (en una radiografía, la primera). */
function coverOf(study: ScannedStudy) {
  const series = [...study.series].sort((a, b) => b.instances.length - a.instances.length)[0];
  if (!series) return null;
  const n = series.instances.length;
  return { seriesUid: series.uid, file: series.instances[n > 4 ? Math.floor(n / 2) : 0].file };
}

/**
 * Subir imágenes a la ficha, todo en una pantalla: el CD o la carpeta del centro de imágenes, fotos, radiografías en
 * JPG y exámenes en PDF, juntos. Reconoce qué es cada cosa, compara el nombre del CD con el de la ficha y pide solo lo
 * que falta.
 */
export default function UploadImagesPanel({
  open,
  patient,
  plans,
  zones,
  links,
  freeBytes,
  canShare,
  incoming,
  onIncoming,
  onClose,
  onSaved,
}: {
  open: boolean;
  patient: FichaPatient & { id: string };
  plans: Array<{ id: string; name: string }>;
  /** Zonas que ya usó esta persona. */
  zones: string[];
  /** Cita y atención desde donde se sube. */
  links?: { appointmentId?: string | null; clinicalVisitId?: string | null };
  freeBytes: number | null;
  canShare: boolean;
  /** Archivos que se soltaron sobre la ficha antes de abrir. */
  incoming?: SourceFile[] | null;
  onIncoming?: () => void;
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const firstName = patient.firstName.trim().split(/\s+/)[0] || "esta persona";
  const today = chileDateString(new Date());
  const dicom = useFeature("dicom");
  const [items, setItems] = useState<UploadItem[]>([]);
  const [extra, setExtra] = useState<PdfItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [noPlan, setNoPlan] = useState(false);
  const [shared, setShared] = useState(false);
  const [details, setDetails] = useState(false);
  const [planId, setPlanId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<{ label: string; done: number; total: number } | null>(null);
  const [touch, setTouch] = useState(false);
  // Consentimiento para fotos: null = todavía no se sabe.
  const [consent, setConsent] = useState<boolean | null>(null);
  const [consentText, setConsentText] = useState("");
  const [signer, setSigner] = useState("");
  const [relation, setRelation] = useState("");
  const [consentBusy, setConsentBusy] = useState(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  /** Informes ya guardados: si hay que reintentar el estudio, no se repiten. */
  const savedReports = useRef(new Set<string>());

  const fullName = [patient.firstName, patient.lastName, patient.secondLastName ?? ""].join(" ").replace(/\s+/g, " ").trim();
  const change = (key: string, patch: Partial<UploadItem>) => setItems((list) => list.map((x) => (x.key === key ? ({ ...x, error: null, ...patch } as UploadItem) : x)));
  const drop = (key: string) => setItems((list) => list.filter((x) => x.key !== key));

  useEffect(() => setTouch(window.matchMedia("(pointer: coarse)").matches), []);
  useEffect(() => {
    if (!open || consent !== null) return;
    fetch(`/api/patients/${patient.id}/consents`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j?.ok) return;
        setConsent((j.items as Array<{ scope: string }>).some((c) => c.scope === "PHOTOS"));
        setConsentText(j.photosText ?? "");
      })
      .catch(() => undefined);
  }, [open, consent, patient.id]);

  // Con una subida en curso, cerrar la pestaña la corta: se avisa.
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  const analyze = useCallback(
    async (files: SourceFile[], source: Source) => {
      if (!files.length) return;
      setError(null);
      setNotes([]);
      setBusy("Mirando los archivos…");
      const news: string[] = [];
      try {
        const zip = files.some((f) => /\.zip$/i.test(f.path));
        const expanded = await expandZips(files, freeBytes);
        const found = await scanFiles(expanded, (d, t) => {
          if (t > 20 && (d % 10 === 0 || d === t)) setBusy(`Mirando ${d} de ${t} archivos…`);
        });
        const now = chileDateString(new Date());
        const dateOf = (f: SourceFile) => {
          const d = f.modified ? chileDateString(new Date(f.modified)) : now;
          return d > now || d < "1990" ? now : d;
        };

        // Estudios del CD, con el nombre del archivo comparado contra la ficha.
        const studies: StudyItem[] = [];
        for (const group of found.groups) {
          const match = scorePatientMatch(group.patient, patient);
          for (const study of group.studies) {
            studies.push({ type: "study", key: study.uid, on: match.level === "ok", group, study, match, reason: "", thumb: null, source: zip ? "ZIP" : source, reports: [] });
          }
        }
        setNoPlan(studies.length > 0 && !dicom.allowed);
        if (!dicom.allowed) studies.length = 0;

        // PDF: el informe va con su estudio; el resto son exámenes sueltos.
        const pdfs: PdfItem[] = [];
        const others: PdfItem[] = [];
        const places = studies.flatMap((s) => s.study.series.flatMap((x) => x.instances.slice(0, 1).map((i) => ({ path: i.file.path, value: s }))));
        for (const { file, studyUid } of found.pdfs) {
          const home = studyUid ? studies.find((s) => s.study.uid === studyUid) : file.loose ? null : closestPath(file.path, places);
          const key = `${file.path}|${file.size}`;
          if (home) home.reports.push({ key, on: Boolean(studyUid) || !looksLikeManual(file.path), file, name: fileName(file.path) });
          else {
            const item: PdfItem = { type: "pdf", key, on: true, file, name: nameFromFile(file.path), date: dateOf(file) };
            (file.loose || !looksLikeManual(file.path) ? pdfs : others).push(item);
          }
        }

        // Fotos y radiografías en JPG: se enderezan y se achican aquí, antes de subirlas.
        const pictures: PictureItem[] = [];
        const queue = [...found.pictures, ...found.heic];
        if (queue.length > MAX_PICTURES) news.push(`Son ${queue.length} imágenes. Se agregaron las primeras ${MAX_PICTURES}: guarda estas y sigue con el resto.`);
        for (const [i, f] of Array.from(queue.slice(0, MAX_PICTURES).entries())) {
          if (queue.length > 2) setBusy(`Preparando ${i + 1} de ${Math.min(queue.length, MAX_PICTURES)} imágenes…`);
          try {
            const bytes = await f.read();
            const ready = await preparePicture(bytes);
            const name = nameFromFile(f.path);
            pictures.push({ type: "picture", key: `${f.path}|${f.size}`, on: true, blob: ready.blob, thumb: ready.thumb, kind: ready.gray ? "XRAY" : "PHOTO", zone: ready.gray ? "" : name, name, date: cameraNotes(bytes).date ?? dateOf(f) });
          } catch {
            news.push(`«${fileName(f.path)}» ${found.heic.includes(f) ? HEIC_HELP : "no se pudo abrir: el archivo está dañado."}`);
          }
        }

        if (found.closedReports) news.push("El estudio trae un informe en un formato propio de su centro, que Zensya no puede mostrar. Pídeles el informe en PDF.");
        const added: UploadItem[] = [...studies, ...pictures, ...pdfs];
        if (!added.length && !others.length && !news.length && found.groups.length === 0) news.push("No encontramos imágenes ni exámenes ahí. Prueba con la carpeta completa del CD, fotos JPG o un PDF.");
        setItems((list) => [...list, ...added.filter((x) => !list.some((y) => y.key === x.key))]);
        setExtra((list) => [...list, ...others.filter((x) => !list.some((y) => y.key === x.key))]);
        setNotes(news);

        // Las miniaturas del CD se dibujan después: la tarjeta ya se puede usar.
        for (const s of studies) {
          const cover = coverOf(s.study);
          if (!cover) continue;
          const thumb = await drawFileThumb(new Blob([(await cover.file.read()) as BlobPart])).catch(() => null);
          if (thumb) setItems((list) => list.map((x) => (x.key === s.key && x.type === "study" ? { ...x, thumb } : x)));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudieron leer los archivos.");
      } finally {
        setBusy(null);
      }
    },
    [dicom.allowed, freeBytes, patient],
  );

  useEffect(() => {
    if (!open || !incoming?.length) return;
    void analyze(incoming, "DRAG_DROP");
    onIncoming?.();
  }, [open, incoming, onIncoming, analyze]);

  // Copiar la foto en WhatsApp Web y pegarla aquí. Pegar texto en un campo sigue igual.
  useEffect(() => {
    if (!open || saving || busy) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      void analyze(files.map((f, i) => fromFile(f, `pegada-${Date.now()}-${i}`, true)), "FILES");
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [open, saving, busy, analyze]);

  const pickFolder = async () => {
    const w = window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> };
    if (!w.showDirectoryPicker) return folderInput.current?.click();
    try {
      const dir = await w.showDirectoryPicker();
      setBusy("Leyendo la carpeta…");
      await analyze(await filesFromDirectoryHandle(dir), "FOLDER");
    } catch (e) {
      setBusy(null);
      if ((e as DOMException)?.name !== "AbortError") setError("No se pudo abrir la carpeta. Prueba arrastrándola hasta aquí.");
    }
  };

  const chosen = items.filter((x) => x.on);
  const photosWaiting = chosen.some((x) => x.type === "picture" && x.kind === "PHOTO") && consent === false;
  const reasonMissing = chosen.some((x) => x.type === "study" && x.match.level === "block" && x.reason.trim().length < REASON_MIN);
  const weight = chosen.reduce((n, x) => n + (x.type === "study" ? x.study.totalBytes : x.type === "picture" ? x.blob.size : x.file.size), 0);
  const noSpace = freeBytes !== null && weight > freeBytes;
  const usedZones = useMemo(() => Array.from(new Set([...items.flatMap((x) => (x.type === "picture" && x.zone.trim() ? [x.zone.trim()] : [])), ...zones])), [items, zones]);

  const recordConsent = async () => {
    const name = signer.trim() || fullName;
    setConsentBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patient.id}/consents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "PHOTOS", signerName: name, relation: relation.trim() || null }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error);
      setConsent(true);
    } catch (e) {
      setError((e instanceof Error && e.message) || "No se pudo guardar la autorización. Revisa tu internet y prueba de nuevo.");
    } finally {
      setConsentBusy(false);
    }
  };

  /** Hoy va con la hora real; otro día, a mediodía, para que no se corra de fecha. */
  const at = (date: string) => (date === today ? new Date().toISOString() : `${date}T15:00:00.000Z`);

  const saveOne = async (item: UploadItem, signal: AbortSignal, step: (label: string) => void) => {
    const common = { ...links, treatmentPlanId: planId || null, observation: note.trim() || null, shared: canShare && shared };
    if (item.type === "picture") {
      const file = await uploadFile(patient.id, item.blob, item.kind);
      const zone = item.zone.trim();
      const name = item.kind === "PHOTO" ? zone || "Foto clínica" : item.name.trim() || "Radiografía o imagen";
      await saveToFile(patient.id, { ...common, studyName: name, file, kind: item.kind, zone: item.kind === "PHOTO" ? zone || null : null, studiedAt: at(item.date), thumbnail: item.thumb });
      return;
    }
    if (item.type === "pdf") {
      const file = await uploadFile(patient.id, new Blob([(await item.file.read()) as BlobPart], { type: "application/pdf" }), "EXAM_PDF");
      await saveToFile(patient.id, { ...common, studyName: item.name.trim() || "Examen en PDF", file, kind: "EXAM_PDF", studiedAt: at(item.date) });
      return;
    }
    const title = studyTitle(item.study.description, item.study.modalities);
    const r = await importStudy({
      patientId: patient.id,
      source: item.source,
      group: item.group,
      study: item.study,
      overrideReason: item.match.level === "block" ? item.reason.trim() : null,
      links,
      signal,
      onProgress: (p) => step(p.phase === "upload" ? `${title}: ${p.done} de ${p.total} imágenes` : title),
    });
    const cover = coverOf(item.study);
    if (cover && item.thumb) {
      await fetch(`/api/imaging/dicom/studies/${r.studyId}/thumbnails`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ seriesUid: cover.seriesUid, image: item.thumb }] }) }).catch(() => undefined);
    }
    const date = dicomDateToIso(item.study.date);
    for (const report of item.reports.filter((x) => x.on && !savedReports.current.has(x.key))) {
      step(`${title}: su informe`);
      const file = await uploadFile(patient.id, new Blob([(await report.file.read()) as BlobPart], { type: "application/pdf" }), "EXAM_PDF");
      await saveToFile(patient.id, { ...links, studyName: `Informe de ${title.charAt(0).toLowerCase()}${title.slice(1)}`, file, kind: "EXAM_PDF", reportOfStudyId: r.studyId, studiedAt: at(date ?? today), shared: canShare && shared });
      savedReports.current.add(report.key);
    }
    if (canShare && shared) await fetch(`/api/imaging/dicom/studies/${r.studyId}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shared: true }) }).catch(() => undefined);
    if (signal.aborted) throw new UploadError("Se detuvo antes de terminar. Guarda de nuevo para subir lo que falta.");
    if (r.failed) throw new UploadError(`Se guardaron ${r.instanceCount} imágenes y faltaron ${r.failed}. Guarda de nuevo para subir las que faltan.`);
  };

  const save = async () => {
    setError(null);
    setFull(false);
    abort.current = new AbortController();
    const { signal } = abort.current;
    let ok = 0;
    let failed = 0;
    for (const [i, item] of Array.from(chosen.entries())) {
      if (signal.aborted) break;
      const label = item.type === "study" ? studyTitle(item.study.description, item.study.modalities) : item.type === "pdf" ? item.name || "Examen en PDF" : item.zone || item.name || "Imagen";
      setSaving({ label, done: i, total: chosen.length });
      try {
        await saveOne(item, signal, (l) => setSaving({ label: l, done: i, total: chosen.length }));
        drop(item.key);
        ok += 1;
      } catch (e) {
        failed += 1;
        const code = (e as { code?: string })?.code;
        change(item.key, { error: e instanceof Error ? e.message : "No se pudo guardar." });
        if (code === "PHOTO_CONSENT_REQUIRED") setConsent(false);
        if (code === "STORAGE_FULL") setFull(true);
        // Sin espacio o sin internet, lo que sigue también fallaría.
        if (code === "STORAGE_FULL" || code === "OFFLINE") break;
      }
    }
    setSaving(null);
    if (ok) onSaved(ok);
    if (failed) setError(failed === 1 ? "Una no se pudo guardar. Mira qué dice y prueba de nuevo." : `${failed} no se pudieron guardar. Mira qué dicen y prueba de nuevo.`);
    else if (!signal.aborted) {
      setItems([]);
      setExtra([]);
      setNote("");
      setPlanId("");
      setShared(false);
      onClose();
    }
  };

  const pickers = (small: boolean) => (
    <div className={cn("flex flex-wrap gap-2", !small && "justify-center")}>
      <Button size={small ? "sm" : "md"} variant={small ? "secondary" : "primary"} icon={FileUp} disabled={Boolean(busy || saving)} onClick={() => filesInput.current?.click()}>
        {small ? "Más archivos" : "Elegir archivos"}
      </Button>
      {touch ? (
        <Button size={small ? "sm" : "md"} variant="secondary" icon={Camera} disabled={Boolean(busy || saving)} onClick={() => cameraInput.current?.click()}>
          Tomar foto
        </Button>
      ) : (
        <Button size={small ? "sm" : "md"} variant="secondary" icon={Disc3} disabled={Boolean(busy || saving)} onClick={() => void pickFolder()}>
          {small ? "CD o carpeta" : "Elegir CD o carpeta"}
        </Button>
      )}
    </div>
  );
  const take = (e: React.ChangeEvent<HTMLInputElement>, source: Source, loose: boolean) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    void analyze(list.map((f) => fromFile(f, loose ? f.name : undefined, loose)), source);
  };
  const empty = items.length === 0 && extra.length === 0;

  return (
    <SidePanel
      open={open}
      onClose={saving ? () => undefined : onClose}
      title="Subir imágenes"
      description={`A la ficha de ${firstName}. Fotos, radiografías, el CD del centro de imágenes o exámenes en PDF.`}
      width={640}
      footer={
        saving ? (
          <Button variant="secondary" onClick={() => abort.current?.abort()}>Detener</Button>
        ) : (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setItems([]);
                setExtra([]);
                setNotes([]);
                setError(null);
                onClose();
              }}
            >
              {empty ? "Cerrar" : "Cancelar"}
            </Button>
            <Button icon={Upload} disabled={!chosen.length || Boolean(busy) || photosWaiting || reasonMissing || noSpace} onClick={() => void save()}>
              {chosen.length > 1 ? `Guardar las ${chosen.length}` : "Guardar en la ficha"}
            </Button>
          </>
        )
      }
    >
      <div
        className="flex min-h-full flex-col gap-4"
        onDragOver={(e) => {
          if (saving || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
        onDrop={(e) => {
          if (saving) return;
          e.preventDefault();
          setDragging(false);
          setBusy("Leyendo lo que soltaste…");
          void filesFromDataTransfer(e.dataTransfer.items).then((files) => (files.length ? analyze(files, "DRAG_DROP") : setBusy(null)));
        }}
      >
        <input ref={filesInput} type="file" multiple className="hidden" aria-label="Elegir archivos" onChange={(e) => take(e, "FILES", true)} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Tomar foto" onChange={(e) => take(e, "FILES", true)} />
        <input
          ref={folderInput}
          type="file"
          multiple
          className="hidden"
          aria-label="Elegir carpeta"
          // @ts-expect-error: atributos no estándar para elegir carpetas (Firefox y Safari).
          webkitdirectory=""
          directory=""
          onChange={(e) => take(e, "FOLDER", false)}
        />

        {saving ? (
          <div className="rounded-2xl border border-line bg-surface p-4" aria-live="polite">
            <ProgressBar value={saving.done} max={saving.total} label={saving.total > 1 ? `Guardando ${saving.done + 1} de ${saving.total}` : "Guardando…"} detail={saving.label} />
            <p className="mt-2 text-sm text-ink-2">Puedes seguir mirando la ficha. No cierres esta pestaña hasta que termine.</p>
          </div>
        ) : empty ? (
          <div className={cn("flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed px-5 py-12 text-center transition", dragging ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
            {busy ? (
              <p className="flex items-center gap-2 text-ink-2" role="status">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {busy}
              </p>
            ) : (
              <>
                <Upload className="h-9 w-9 text-accent-strong" aria-hidden />
                <div>
                  <p className="font-display text-lg font-bold text-ink">{touch ? "¿Qué quieres subir?" : "Suelta aquí lo que trajo"}</p>
                  <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">El CD completo, fotos, radiografías o PDF, todo junto. Zensya reconoce qué es cada cosa.{touch ? "" : " También puedes copiar una imagen de WhatsApp y pegarla aquí."}</p>
                </div>
                {pickers(false)}
              </>
            )}
          </div>
        ) : (
          <div className={cn("flex items-center justify-between gap-3 rounded-2xl transition", dragging && "bg-accent-soft outline-dashed outline-2 outline-offset-4 outline-[var(--accent)]")}>
            {busy ? (
              <p className="flex min-h-[40px] items-center gap-2 text-sm text-ink-2" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {busy}
              </p>
            ) : (
              pickers(true)
            )}
          </div>
        )}

        {notes.map((n) => (
          <p key={n} role="status" className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-ink">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden /> {n}
          </p>
        ))}
        {noPlan ? <PlanUpsellCard feature="dicom" isAdmin={dicom.isAdmin} planName={dicom.planName} /> : null}

        {photosWaiting && !saving ? (
          <section className="rounded-2xl border border-line bg-surface p-4">
            <p className="flex items-center gap-2 font-semibold text-ink">
              <ShieldCheck className="h-5 w-5 text-accent-strong" aria-hidden /> Falta la autorización para guardar fotos
            </p>
            <p className="mt-1.5 text-sm text-ink-2">{consentText}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Quién autoriza">
                <Input value={signer} onChange={(e) => setSigner(e.target.value)} placeholder={fullName} maxLength={120} />
              </Field>
              <Field label="Qué es de la persona" optional>
                <Input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Madre, tutor… si no es ella misma" maxLength={60} />
              </Field>
            </div>
            <Button className="mt-3" size="sm" icon={ShieldCheck} loading={consentBusy} onClick={() => void recordConsent()}>
              Sí, autorizó
            </Button>
          </section>
        ) : null}

        {items.length ? (
          <ul className="flex flex-col gap-3">
            {items.map((x) =>
              x.type === "study" ? (
                <StudyCard key={x.key} item={x} firstName={firstName} disabled={Boolean(saving)} onChange={(p) => change(x.key, p)} onRemove={() => drop(x.key)} />
              ) : x.type === "picture" ? (
                <PictureCard key={x.key} item={x} zones={usedZones} today={today} disabled={Boolean(saving)} onChange={(p) => change(x.key, p)} onRemove={() => drop(x.key)} />
              ) : (
                <PdfCard key={x.key} item={x} today={today} disabled={Boolean(saving)} onChange={(p) => change(x.key, p)} onRemove={() => drop(x.key)} />
              ),
            )}
          </ul>
        ) : null}
        {extra.length && !saving ? (
          <div className="text-sm text-ink-2">
            <p>También venían estos PDF, que parecen instrucciones:</p>
            <ul className="mt-1 flex flex-col">
              {extra.map((x) => (
                <li key={x.key} className="flex min-h-[40px] items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{fileName(x.file.path)}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setExtra((l) => l.filter((y) => y.key !== x.key));
                      setItems((l) => [...l, x]);
                    }}
                  >
                    Agregar
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {items.length && !saving ? (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            {canShare ? (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-ink">{firstName} lo ve en su portal</p>
                  <p className="text-sm text-ink-3">{shared ? "Podrá abrirlo desde su celular. Tu nota no la ve." : "Apagado: lo ve solo el equipo clínico."}</p>
                </div>
                <Switch checked={shared} onChange={setShared} label={`${firstName} lo ve en su portal`} />
              </div>
            ) : (
              <p className="text-sm text-ink-3">Lo ve solo el equipo clínico.</p>
            )}
            <button type="button" aria-expanded={details} onClick={() => setDetails((v) => !v)} className="flex min-h-[40px] items-center gap-1.5 self-start text-sm font-medium text-accent-strong">
              <ChevronDown className={cn("h-4 w-4 transition", details && "rotate-180")} aria-hidden /> {plans.length ? "Agregar una nota o el tratamiento" : "Agregar una nota"}
            </button>
            {details ? (
              <div className="grid gap-3">
                {plans.length ? (
                  <Field label="Tratamiento" optional>
                    <Select value={planId} onChange={setPlanId} ariaLabel="Tratamiento" options={[{ value: "", label: "Ninguno" }, ...plans.map((p) => ({ value: p.id, label: p.name }))]} />
                  </Field>
                ) : null}
                <Field label="Nota para el equipo" optional>
                  <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
                </Field>
              </div>
            ) : null}
          </div>
        ) : null}

        {noSpace ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            Esto pesa {formatBytes(weight)} y quedan {formatBytes(freeBytes ?? 0)} libres.{" "}
            <LinkIfAllowed href="/configuracion/plan" className="font-semibold underline" otherwise="Avísale a administración.">Ver el plan</LinkIfAllowed>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {error}{" "}
            {full ? <LinkIfAllowed href="/configuracion/plan" className="font-semibold underline" otherwise="Avísale a administración.">Ver el plan</LinkIfAllowed> : null}
          </p>
        ) : null}
      </div>
    </SidePanel>
  );
}

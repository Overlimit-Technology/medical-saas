"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, Loader2, ScanLine, ShieldCheck, Upload } from "lucide-react";
import { Badge, Button, Field, ProgressBar, SidePanel, Stepper, Textarea } from "@/presentation/ui";
import { dicomDateToIso, dicomNameToDisplay } from "@/lib/imaging/dicomHeader";
import { scorePatientMatch, type FichaPatient, type MatchDetail } from "@/lib/imaging/dicomMatch";
import { expandZips, filesFromDataTransfer, filesFromDirectoryHandle, formatBytes, fromFile, scanFiles, type ScanResult, type SourceFile } from "./dicomScan";
import { DicomApiError, importStudy, type UploadProgress } from "./dicomUpload";

type Source = "FOLDER" | "ZIP" | "DRAG_DROP" | "FILES";
type Choice = { confirmed: boolean; reason: string };
type Outcome = { key: string; label: string; status: "ok" | "partial" | "error"; detail: string };

const STEPS = [
  { key: "elegir", label: "Elegir" },
  { key: "verificar", label: "Verificar" },
  { key: "subir", label: "Subir" },
];

/** Fecha AAAA-MM-DD con año (las del estudio y el nacimiento no tienen hora: se leen en UTC). */
const fmtDate = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

const studyKey = (groupKey: string, uid: string) => `${groupKey}::${uid}`;

function MatchBadge({ m }: { m: MatchDetail }) {
  if (m.level === "ok") return <Badge tone="success">Coincide ({m.score})</Badge>;
  if (m.level === "warn") return <Badge tone="warning">Revisar ({m.score})</Badge>;
  return <Badge tone="danger">No coincide ({m.score})</Badge>;
}

const RUT_LABEL = { match: "RUT igual", mismatch: "RUT distinto", absent: "Sin RUT" } as const;
const NAME_LABEL = { full: "Nombre igual", partial: "Nombre parecido", none: "Nombre distinto", absent: "Sin nombre" } as const;
const BIRTH_LABEL = { match: "Nacimiento igual", mismatch: "Nacimiento distinto", absent: "Sin nacimiento" } as const;

/**
 * PA18 · Importar un estudio DICOM a la ficha: Elegir (carpeta, CD/USB, ZIP o arrastrar) → Verificar (paciente del
 * encabezado contra la ficha, por estudio) → Subir (privado, con avance). Nunca se asocia todo junto.
 */
export default function DicomImportPanel({
  open,
  patient,
  freeBytes,
  onClose,
  onDone,
}: {
  open: boolean;
  patient: FichaPatient & { id: string };
  freeBytes: number | null;
  onClose: () => void;
  onDone: (firstStudyId: string | null) => void;
}) {
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<Source>("FOLDER");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [progress, setProgress] = useState<{ label: string; p: UploadProgress } | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [dragging, setDragging] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const uploading = step === 2 && Boolean(progress) && progress?.p.phase !== "done";

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setScan(null);
    setChoices({});
    setError(null);
    setOutcomes([]);
    setProgress(null);
  }, [open]);

  // Si se intenta cerrar la pestaña con una subida en curso, se avisa.
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  async function analyze(files: SourceFile[], src: Source) {
    setError(null);
    setSource(src);
    try {
      setBusy("Abriendo archivos…");
      const expanded = await expandZips(files, freeBytes);
      setBusy(`Leyendo encabezados (0 de ${expanded.length})…`);
      const result = await scanFiles(expanded, (d, t) => {
        if (d % 10 === 0 || d === t) setBusy(`Leyendo encabezados (${d} de ${t})…`);
      });
      if (result.groups.length === 0) {
        setError(expanded.length === 0 ? "No se encontraron archivos." : "No se encontraron imágenes DICOM en lo que elegiste.");
        return;
      }
      setScan(result);
      setChoices({});
      setStep(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron leer los archivos.");
    } finally {
      setBusy(null);
    }
  }

  async function pickFolder() {
    const w = window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> };
    if (!w.showDirectoryPicker) {
      folderInput.current?.click();
      return;
    }
    try {
      const dir = await w.showDirectoryPicker();
      setBusy("Recorriendo la carpeta…");
      const files = await filesFromDirectoryHandle(dir);
      await analyze(files, "FOLDER");
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setError("No se pudo abrir la carpeta.");
      setBusy(null);
    }
  }

  const matches = new Map<string, MatchDetail>();
  for (const g of scan?.groups ?? []) matches.set(g.key, scorePatientMatch(g.patient, patient));

  const selected = (scan?.groups ?? []).flatMap((g) =>
    g.studies.filter((s) => choices[studyKey(g.key, s.uid)]?.confirmed).map((s) => ({ g, s, m: matches.get(g.key)!, reason: choices[studyKey(g.key, s.uid)]?.reason ?? "" })),
  );
  const missingReason = selected.some((x) => x.m.level === "block" && x.reason.trim().length < 10);
  const selectedBytes = selected.reduce((n, x) => n + x.s.totalBytes, 0);
  const noSpace = freeBytes !== null && selectedBytes > freeBytes;

  async function upload() {
    setStep(2);
    setOutcomes([]);
    abort.current = new AbortController();
    const done: Outcome[] = [];
    let firstId: string | null = null;
    for (const { g, s, m, reason } of selected) {
      const label = s.description || `Estudio del ${fmtDate(dicomDateToIso(s.date) ?? new Date().toISOString().slice(0, 10))}`;
      try {
        const r = await importStudy({
          patientId: patient.id,
          source,
          group: g,
          study: s,
          overrideReason: m.level === "block" ? reason.trim() : null,
          signal: abort.current.signal,
          onProgress: (p) => setProgress({ label, p }),
        });
        firstId = firstId ?? r.studyId;
        done.push({
          key: s.uid,
          label,
          status: r.failed > 0 ? "partial" : "ok",
          detail: r.failed > 0 ? `${r.instanceCount} imágenes guardadas, ${r.failed} no se pudieron subir. Vuelve a importarlo para agregar las que faltan.` : `${r.instanceCount} imágenes guardadas.`,
        });
      } catch (e) {
        done.push({ key: s.uid, label, status: "error", detail: e instanceof DicomApiError || e instanceof Error ? e.message : "No se pudo importar." });
      }
      setOutcomes([...done]);
      if (abort.current.signal.aborted) break;
    }
    setProgress((p) => (p ? { ...p, p: { ...p.p, phase: "done" } } : p));
    if (done.some((d) => d.status !== "error")) onDone(firstId);
  }

  const footer =
    step === 0 ? (
      <Button variant="secondary" onClick={onClose}>Cancelar</Button>
    ) : step === 1 ? (
      <>
        <Button variant="secondary" onClick={() => setStep(0)}>Atrás</Button>
        <Button icon={Upload} disabled={selected.length === 0 || missingReason || noSpace} onClick={() => void upload()}>
          {selected.length > 1 ? `Subir ${selected.length} estudios` : "Subir estudio"}
        </Button>
      </>
    ) : uploading ? (
      <Button variant="secondary" onClick={() => abort.current?.abort()}>Detener</Button>
    ) : (
      <Button onClick={onClose}>Listo</Button>
    );

  return (
    <SidePanel open={open} onClose={uploading ? () => undefined : onClose} title="Importar estudio DICOM" description="Desde una carpeta, un CD o USB, o un ZIP. Las imágenes se guardan privadas en la ficha." width={620} footer={footer}>
      <div className="flex flex-col gap-5">
        <Stepper steps={STEPS} current={step} />

        {error ? (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
          </p>
        ) : null}

        {step === 0 ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const items = e.dataTransfer.items;
              setBusy("Recorriendo lo que arrastraste…");
              void filesFromDataTransfer(items).then((files) => analyze(files, files.some((f) => /\.zip$/i.test(f.path)) ? "ZIP" : "DRAG_DROP"));
            }}
            className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${dragging ? "border-accent bg-accent-soft" : "border-line bg-surface-2"}`}
          >
            {busy ? (
              <p className="flex items-center gap-2 text-sm text-ink-2" aria-live="polite">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {busy}
              </p>
            ) : (
              <>
                <ScanLine className="h-8 w-8 text-ink-3" aria-hidden />
                <p className="text-sm text-ink-2">Arrastra aquí la carpeta del CD o USB, o un ZIP con el estudio.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button icon={FolderOpen} onClick={() => void pickFolder()}>Elegir carpeta</Button>
                  <Button variant="secondary" onClick={() => filesInput.current?.click()}>Elegir ZIP o archivos</Button>
                </div>
                <p className="text-xs text-ink-3">Se leen solo los datos del estudio para verificar al paciente. Nada se sube hasta que lo confirmes.</p>
              </>
            )}
            <input
              ref={folderInput}
              type="file"
              className="hidden"
              multiple
              // @ts-expect-error: atributos no estándar para elegir carpetas (Firefox y Safari).
              webkitdirectory=""
              directory=""
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (list.length) void analyze(list.map((f) => fromFile(f)), "FOLDER");
              }}
            />
            <input
              ref={filesInput}
              type="file"
              className="hidden"
              multiple
              accept=".zip,.dcm,application/zip,application/dicom,*/*"
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (list.length) void analyze(list.map((f) => fromFile(f, f.name)), list.some((f) => /\.zip$/i.test(f.name)) ? "ZIP" : "FILES");
              }}
            />
          </div>
        ) : null}

        {step === 1 && scan ? (
          <div className="flex flex-col gap-4">
            {scan.groups.length > 1 ? (
              <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-sm text-ink">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden /> Este medio trae estudios de {scan.groups.length} pacientes. Confirma solo los de esta ficha.
              </p>
            ) : null}
            {scan.groups.map((g) => {
              const m = matches.get(g.key)!;
              const birth = dicomDateToIso(g.patient.birthDate);
              return (
                <section key={g.key} className="rounded-2xl border border-line">
                  <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">{dicomNameToDisplay(g.patient.name) || "Sin nombre en el estudio"}</p>
                      <p className="text-xs text-ink-3">
                        ID {g.patient.id || "—"} · Nac. {birth ? fmtDate(birth) : "—"} · Sexo {g.patient.sex || "—"}
                      </p>
                    </div>
                    <MatchBadge m={m} />
                  </header>
                  <p className="px-4 pt-2 text-xs text-ink-3">
                    {[RUT_LABEL[m.rut], NAME_LABEL[m.name], BIRTH_LABEL[m.birthDate]].join(" · ")}
                  </p>
                  <ul className="flex flex-col gap-2 p-4 pt-2">
                    {g.studies.map((s) => {
                      const k = studyKey(g.key, s.uid);
                      const c = choices[k] ?? { confirmed: false, reason: "" };
                      const date = dicomDateToIso(s.date);
                      return (
                        <li key={s.uid} className="rounded-xl bg-surface-2 px-3 py-2">
                          <label className="flex cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              className="mt-1 h-4 w-4 accent-[var(--accent)]"
                              checked={c.confirmed}
                              aria-label={`Confirmar que «${s.description || "el estudio"}» es de este paciente`}
                              onChange={(e) => setChoices((x) => ({ ...x, [k]: { ...c, confirmed: e.target.checked } }))}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-ink">{s.description || "Estudio sin descripción"}</span>
                              <span className="block text-xs text-ink-3">
                                {date ? fmtDate(date) : "Sin fecha"} · {s.modalities.join(", ") || "—"} · {s.series.length} {s.series.length === 1 ? "serie" : "series"} · {s.instanceCount} imágenes · {formatBytes(s.totalBytes)}
                                {s.institution ? ` · ${s.institution}` : ""}
                              </span>
                              <span className="mt-1 block text-xs font-medium text-ink-2">
                                {m.level === "block" ? "Es este paciente (requiere motivo)" : "Es de este paciente"}
                              </span>
                            </span>
                          </label>
                          {c.confirmed && m.level === "block" ? (
                            <div className="mt-2">
                              <Field label="Motivo" hint="Queda en el historial de auditoría. Mínimo 10 caracteres.">
                                <Textarea rows={2} value={c.reason} onChange={(e) => setChoices((x) => ({ ...x, [k]: { ...c, reason: e.target.value } }))} placeholder="Ej.: el centro registró al paciente con su pasaporte." />
                              </Field>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {scan.skipped + scan.notDicom > 0 ? (
              <p className="text-xs text-ink-3">Se omitieron {scan.skipped + scan.notDicom} archivos que no son imágenes DICOM (visores del CD, índices o reportes).</p>
            ) : null}
            {noSpace ? (
              <p className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Lo elegido pesa {formatBytes(selectedBytes)} y la sede tiene {formatBytes(freeBytes ?? 0)} libres. Revisa tu plan en Configuración › Plan.
              </p>
            ) : null}
            <p className="flex items-center gap-2 text-xs text-ink-3">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Los datos del paciente del estudio se guardan cifrados.
            </p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-4" aria-live="polite">
            {progress && progress.p.phase !== "done" ? (
              <div className="rounded-2xl border border-line p-4">
                <ProgressBar
                  value={progress.p.done}
                  max={progress.p.total}
                  label={progress.p.phase === "start" ? `Verificando «${progress.label}»…` : progress.p.phase === "finish" ? "Cerrando…" : `Subiendo «${progress.label}»`}
                  detail={progress.p.failed ? `${progress.p.failed} con error` : undefined}
                />
                <p className="mt-2 text-xs text-ink-3">Puedes seguir mirando la ficha, pero no cierres esta pestaña hasta que termine.</p>
              </div>
            ) : null}
            {outcomes.map((o) => (
              <p key={o.key} className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${o.status === "error" ? "bg-danger-soft text-danger" : o.status === "partial" ? "bg-warning-soft text-ink" : "bg-success-soft text-ink"}`}>
                {o.status === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                <span>
                  <span className="font-semibold">{o.label}:</span> {o.detail}
                </span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </SidePanel>
  );
}

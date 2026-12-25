"use client";

import { DICOM_MAX_INSTANCE_BYTES, ZIP_MAX_ENTRIES, ZIP_MAX_RATIO, ZIP_MAX_TOTAL_BYTES, isIgnoredUpload, isPdfPath, isPicturePath, safeZipPath } from "@/lib/imaging/dicomPaths";
import { encapsulatedPdf, isEncapsulatedPdf, isStructuredReport, isViewableSopClass, parseDicomHeader, type DicomHeader, type DicomPatient } from "@/lib/imaging/dicomHeader";
import { sniffFile } from "@/lib/imaging/picture";

/**
 * Reúne lo que la persona eligió (carpeta, CD o USB, ZIP, archivos sueltos o arrastrados) y dice qué es: estudios de
 * imágenes agrupados por paciente, fotos y PDF. Lee solo los encabezados y nada sale del equipo en este paso.
 */

export type SourceFile = {
  path: string;
  size: number;
  /** Se eligió este archivo, no una carpeta: si es una foto, se guarda aunque venga junto a un CD. */
  loose?: boolean;
  /** Fecha del archivo (de la foto), si se sabe. */
  modified?: number;
  read: () => Promise<Uint8Array>; head: (n: number) => Promise<Uint8Array>;
};
export type ScannedInstance = { file: SourceFile; header: DicomHeader };
export type ScannedSeries = { uid: string; modality: string | null; description: string | null; number: number | null; instances: ScannedInstance[] };
export type ScannedStudy = {
  uid: string;
  description: string | null;
  date: string | null;
  accession: string | null;
  institution: string | null;
  modalities: string[];
  series: ScannedSeries[];
  instanceCount: number;
  totalBytes: number;
};
export type ScannedPatient = { key: string; patient: DicomPatient; studies: ScannedStudy[] };
export type ScanResult = {
  groups: ScannedPatient[];
  /** Fotos y radiografías en JPG, PNG o WebP. */
  pictures: SourceFile[];
  /** PDF; con `studyUid` si venía dentro de un estudio. */
  pdfs: Array<{ file: SourceFile; studyUid: string | null }>;
  /** Fotos del iPhone que este navegador quizás no pueda abrir. */
  heic: SourceFile[];
  /** Informes en un formato que Zensya no muestra. */
  closedReports: number;
};

export function fromFile(file: File, path?: string, loose = false): SourceFile {
  return {
    path: path ?? ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name),
    size: file.size,
    loose,
    modified: file.lastModified || undefined,
    read: async () => new Uint8Array(await file.arrayBuffer()),
    head: async (n) => new Uint8Array(await file.slice(0, n).arrayBuffer()),
  };
}

function fromBytes(path: string, bytes: Uint8Array): SourceFile {
  return { path, size: bytes.length, read: async () => bytes, head: async (n) => bytes.subarray(0, n) };
}

/** Recorre una carpeta elegida con showDirectoryPicker (Chrome y Edge). */
export async function filesFromDirectoryHandle(dir: FileSystemDirectoryHandle, prefix = ""): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  // @ts-expect-error: values() existe en los navegadores que tienen showDirectoryPicker.
  for await (const entry of dir.values() as AsyncIterable<FileSystemHandle>) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "directory") {
      if (/^(__MACOSX|viewer|dicomviewer|program files)$/i.test(entry.name)) continue;
      out.push(...(await filesFromDirectoryHandle(entry as FileSystemDirectoryHandle, path)));
    } else if (!isIgnoredUpload(path)) {
      out.push(fromFile(await (entry as FileSystemFileHandle).getFile(), path));
    }
  }
  return out;
}

/** Recorre lo que se arrastró (archivos y carpetas) con webkitGetAsEntry. */
export async function filesFromDataTransfer(items: DataTransferItemList): Promise<SourceFile[]> {
  const entries = Array.from(items)
    .map((i) => (i.kind === "file" ? i.webkitGetAsEntry?.() : null))
    .filter((e): e is FileSystemEntry => Boolean(e));
  const out: SourceFile[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isFile) {
      if (isIgnoredUpload(path)) return;
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push(fromFile(file, path, !prefix));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (batch.length === 0) break;
      for (const e of batch) await walk(e, path);
    }
  };
  for (const e of entries) await walk(e, "");
  return out;
}

/**
 * Descomprime un ZIP en un Worker (fflate). Topes: entradas, tamaño total y razón de compresión (bombas ZIP);
 * rutas saneadas. Si se pasa un tope, falla con un mensaje claro y no deja nada a medias.
 */
export async function filesFromZip(zip: SourceFile, freeBytes: number | null): Promise<SourceFile[]> {
  const { unzip } = await import("fflate");
  const data = await zip.read();
  const maxTotal = Math.min(ZIP_MAX_TOTAL_BYTES, freeBytes ?? ZIP_MAX_TOTAL_BYTES);
  let entries = 0;
  let total = 0;
  let problem: string | null = null;
  const result = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(
      data,
      {
        filter: (f) => {
          if (problem) return false;
          if (!safeZipPath(f.name, isIgnoredUpload)) return false;
          entries += 1;
          total += f.originalSize;
          if (entries > ZIP_MAX_ENTRIES) problem = `El ZIP tiene más de ${ZIP_MAX_ENTRIES} archivos.`;
          else if (f.originalSize > DICOM_MAX_INSTANCE_BYTES) problem = "El ZIP tiene un archivo demasiado grande para ser una imagen.";
          else if (f.size > 0 && f.originalSize / f.size > ZIP_MAX_RATIO) problem = "El ZIP está comprimido de forma sospechosa y no se abrirá.";
          else if (total > maxTotal) problem = freeBytes !== null && total > freeBytes ? "El ZIP descomprimido no cabe en el espacio libre de la sede." : "El ZIP descomprimido es demasiado grande.";
          return !problem;
        },
      },
      (err, out) => (err ? reject(err) : resolve(out)),
    );
  });
  if (problem) throw new Error(problem);
  return Object.entries(result)
    .map(([name, bytes]) => ({ name: safeZipPath(name, isIgnoredUpload), bytes }))
    .filter((x): x is { name: string; bytes: Uint8Array } => Boolean(x.name))
    .map((x) => fromBytes(`${zip.path}/${x.name}`, x.bytes));
}

const HEAD_BYTES = 256 * 1024;

async function readHeader(f: SourceFile): Promise<DicomHeader | null> {
  if (f.size < 132 && f.size < 64) return null;
  const head = await f.head(Math.min(f.size, HEAD_BYTES));
  let h = parseDicomHeader(head);
  // Encabezado más largo que lo leído (poco común): se lee entero si no es enorme.
  if ((!h || !h.sopInstanceUid) && f.size > HEAD_BYTES && f.size < 8 * 1024 * 1024) h = parseDicomHeader(await f.read());
  return h;
}

const patientKey = (p: DicomPatient) => [p.id ?? "", (p.name ?? "").toUpperCase(), p.birthDate ?? ""].join("|");

/** Lee los encabezados (de a varios a la vez) y agrupa. `onProgress` recibe cuántos lleva de cuántos. */
export async function scanFiles(files: SourceFile[], onProgress?: (done: number, total: number) => void): Promise<ScanResult> {
  const groups = new Map<string, ScannedPatient>();
  const seen = new Set<string>();
  const pictures: SourceFile[] = [];
  const pdfs: ScanResult["pdfs"] = [];
  const heic: SourceFile[] = [];
  let closedReports = 0;
  let done = 0;
  const queue = files.filter((f) => !isIgnoredUpload(f.path));

  const work = async (f: SourceFile) => {
    try {
      // Por su contenido, no por su nombre: una foto puede llegar sin extensión y un PDF con otra.
      const type = f.loose || isPdfPath(f.path) || isPicturePath(f.path) ? sniffFile(await f.head(16)) : "other";
      if (type === "pdf") return void pdfs.push({ file: f, studyUid: null });
      if (type === "heic") return void heic.push(f);
      if (type === "jpg" || type === "png" || type === "webp") return void pictures.push(f);
      const h = await readHeader(f);
      if (!h || !h.studyInstanceUid || !h.sopInstanceUid || seen.has(h.sopInstanceUid)) return; // no es una imagen, o está dos veces
      if (isEncapsulatedPdf(h.sopClassUid)) {
        const pdf = encapsulatedPdf(await f.read());
        seen.add(h.sopInstanceUid);
        if (pdf) pdfs.push({ file: fromBytes(`${f.path}/Informe.pdf`, pdf), studyUid: h.studyInstanceUid });
        else closedReports += 1;
        return;
      }
      if (isStructuredReport(h.sopClassUid)) return void (closedReports += 1);
      if (!h.seriesInstanceUid || !isViewableSopClass(h.sopClassUid) || f.size > DICOM_MAX_INSTANCE_BYTES) return;
      seen.add(h.sopInstanceUid);
      const key = patientKey(h.patient);
      let g = groups.get(key);
      if (!g) {
        g = { key, patient: h.patient, studies: [] };
        groups.set(key, g);
      }
      let study = g.studies.find((s) => s.uid === h.studyInstanceUid);
      if (!study) {
        study = { uid: h.studyInstanceUid, description: h.studyDescription, date: h.studyDate, accession: h.accessionNumber, institution: h.institution, modalities: [], series: [], instanceCount: 0, totalBytes: 0 };
        g.studies.push(study);
      }
      let series = study.series.find((s) => s.uid === h.seriesInstanceUid);
      if (!series) {
        series = { uid: h.seriesInstanceUid, modality: h.modality, description: h.seriesDescription, number: h.seriesNumber, instances: [] };
        study.series.push(series);
      }
      series.instances.push({ file: f, header: h });
      study.instanceCount += 1;
      study.totalBytes += f.size;
      if (h.modality && !study.modalities.includes(h.modality)) study.modalities.push(h.modality);
    } catch {
      /* archivo que no se pudo leer: no es una imagen */
    } finally {
      done += 1;
      onProgress?.(done, queue.length);
    }
  };

  const CONCURRENCY = 12;
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (i < queue.length) {
        const f = queue[i++];
        await work(f);
      }
    }),
  );

  for (const g of Array.from(groups.values())) {
    for (const s of g.studies) {
      s.series.sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999));
      for (const se of s.series) se.instances.sort((a, b) => (a.header.instanceNumber ?? 0) - (b.header.instanceNumber ?? 0));
    }
  }
  const found = Array.from(groups.values());
  // Los JPG de un CD son los íconos de su visor. Solo cuentan si se eligieron a propósito o si no venía nada más.
  const own = (f: SourceFile) => f.loose || found.length === 0;
  const byPath = (a: SourceFile, b: SourceFile) => a.path.localeCompare(b.path, "es", { numeric: true });
  return { groups: found, pictures: pictures.filter(own).sort(byPath), pdfs: pdfs.sort((a, b) => byPath(a.file, b.file)), heic: heic.filter(own), closedReports };
}

/** Separa los ZIP del resto y los descomprime. */
export async function expandZips(files: SourceFile[], freeBytes: number | null): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.path)) out.push(...(await filesFromZip(f, freeBytes)));
    else out.push(f);
  }
  return out;
}

export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${(n / 1024 ** 3).toFixed(2).replace(".", ",")} GB`;
}

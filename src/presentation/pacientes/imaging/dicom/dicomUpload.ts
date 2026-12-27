"use client";

import type { MatchDetail } from "@/lib/imaging/dicomMatch";
import type { ScannedPatient, ScannedStudy } from "./dicomScan";

/**
 * PA18 · Subida de un estudio: empezar (verifica y reserva) → permisos de subida por lote → subir de a 4 a la vez
 * con reintentos → confirmar (el servidor lee cada encabezado) → cerrar. Lo que ya estaba en la sede se salta.
 */

export type UploadProgress = { done: number; failed: number; total: number; phase: "start" | "upload" | "finish" | "done" };

export class DicomApiError extends Error {
  constructor(message: string, readonly code?: string, readonly match?: MatchDetail) {
    super(message);
  }
}

async function api<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) throw new DicomApiError(json.error ?? "No se pudo completar la importación.", json.code, json.match);
  return json as T;
}

type Ticket = { sopUid: string; method: "POST" | "PUT"; url: string; fields?: Record<string, string> };

async function sendOne(ticket: Ticket, bytes: Uint8Array, signal?: AbortSignal) {
  const blob = new Blob([bytes as BlobPart], { type: "application/dicom" });
  if (ticket.method === "PUT") {
    const res = await fetch(ticket.url, { method: "PUT", body: blob, signal, headers: { "Content-Type": "application/dicom" } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "No se pudo subir.");
    return;
  }
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.fields ?? {})) form.append(k, v);
  // La extensión «.dcm» queda en el nombre guardado en Cloudinary: el servidor la espera (`dicomAssetId`). No cambiarla.
  form.append("file", blob, "imagen.dcm");
  const res = await fetch(ticket.url, { method: "POST", body: form, signal });
  // 400 «already exists» = ya se había subido (reintento): se confirma igual.
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const msg = String(j?.error?.message ?? "");
    if (!/already exists/i.test(msg)) throw new Error(msg || "No se pudo subir.");
  }
}

export async function importStudy(input: {
  patientId: string;
  source: "FOLDER" | "ZIP" | "DRAG_DROP" | "FILES";
  group: ScannedPatient;
  study: ScannedStudy;
  overrideReason?: string | null;
  /** Cita y atención desde donde se sube. */
  links?: { appointmentId?: string | null; clinicalVisitId?: string | null };
  signal?: AbortSignal;
  onProgress: (p: UploadProgress) => void;
}) {
  const { study, group } = input;
  const all = study.series.flatMap((s) => s.instances.map((i) => ({ series: s, inst: i })));
  const progress: UploadProgress = { done: 0, failed: 0, total: all.length, phase: "start" };
  input.onProgress({ ...progress });

  const started = await api<{ studyId: string; reservationId: string; existingSops: string[] }>("/api/imaging/dicom/studies", {
    patientId: input.patientId,
    source: input.source,
    studyInstanceUid: study.uid,
    accessionNumber: study.accession,
    description: study.description,
    studyDate: study.date,
    institution: study.institution,
    modalities: study.modalities,
    dicomPatient: { name: group.patient.name, id: group.patient.id, otherIds: group.patient.otherIds.slice(0, 10), birthDate: group.patient.birthDate, sex: group.patient.sex },
    totalBytes: Math.max(1, study.totalBytes),
    instanceCount: all.length,
    overrideReason: input.overrideReason ?? null,
    ...input.links,
  });

  const existing = new Set(started.existingSops);
  const pending = all.filter((x) => !existing.has(x.inst.header.sopInstanceUid!));
  progress.done = all.length - pending.length;
  progress.phase = "upload";
  input.onProgress({ ...progress });

  const BATCH = 40;
  for (let b = 0; b < pending.length; b += BATCH) {
    if (input.signal?.aborted) break;
    const chunk = pending.slice(b, b + BATCH);
    const { tickets } = await api<{ tickets: Ticket[] }>(`/api/imaging/dicom/studies/${started.studyId}/uploads`, {
      items: chunk.map((x) => ({ seriesUid: x.series.uid, sopUid: x.inst.header.sopInstanceUid!, sizeBytes: Math.max(1, x.inst.file.size) })),
    });
    const bySop = new Map(tickets.map((t) => [t.sopUid, t]));
    const uploaded: typeof chunk = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, chunk.length) }, async () => {
        while (next < chunk.length) {
          const x = chunk[next++];
          const ticket = bySop.get(x.inst.header.sopInstanceUid!);
          if (!ticket) continue;
          let ok = false;
          for (let attempt = 0; attempt < 3 && !ok && !input.signal?.aborted; attempt++) {
            try {
              await sendOne(ticket, await x.inst.file.read(), input.signal);
              ok = true;
            } catch {
              await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
            }
          }
          if (ok) uploaded.push(x);
          else {
            progress.failed += 1;
            input.onProgress({ ...progress });
          }
        }
      }),
    );
    for (let c = 0; c < uploaded.length; c += 20) {
      const part = uploaded.slice(c, c + 20);
      const { results } = await api<{ results: Array<{ sopUid: string; ok: boolean }> }>(`/api/imaging/dicom/studies/${started.studyId}/instances`, {
        items: part.map((x) => ({ seriesUid: x.series.uid, sopUid: x.inst.header.sopInstanceUid! })),
      });
      for (const r of results) {
        if (r.ok) progress.done += 1;
        else progress.failed += 1;
      }
      input.onProgress({ ...progress });
    }
  }

  progress.phase = "finish";
  input.onProgress({ ...progress });
  const aborted = Boolean(input.signal?.aborted);
  const fin = await api<{ status: string; instanceCount: number }>(`/api/imaging/dicom/studies/${started.studyId}/finish`, {
    reservationId: started.reservationId,
    failed: progress.failed + (aborted ? all.length - progress.done - progress.failed : 0),
  });
  progress.phase = "done";
  input.onProgress({ ...progress });
  return { studyId: started.studyId, status: fin.status, instanceCount: fin.instanceCount, failed: progress.failed };
}

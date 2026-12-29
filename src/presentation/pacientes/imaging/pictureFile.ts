"use client";

import { PICTURE_MAX_SIDE, REQUEST_MAX_BYTES, cameraNotes, fitWithin, looksGray, sniffFile } from "@/lib/imaging/picture";
import { decodeHeic } from "./heicImage";
import { THUMB_MAX_BYTES, THUMB_SIZE } from "@/lib/imaging/thumbnail";

/** Prepara y sube una foto, una radiografía en JPG o un PDF. */

export type Picture = { blob: Blob; thumb: string | null; gray: boolean };

function draw(img: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; // un PNG transparente no debe quedar negro
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, ctx };
}

const toJpg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/**
 * Endereza la foto, la achica si no cabe en una petición y dibuja su miniatura. Si ya viene derecha y liviana se guarda
 * tal cual, sin perder calidad. Una HEIC del iPhone se guarda siempre como JPG.
 */
export async function preparePicture(bytes: Uint8Array): Promise<Picture> {
  const type = sniffFile(bytes);
  const mime = type === "png" ? "image/png" : type === "webp" ? "image/webp" : type === "heic" ? "image/heic" : "image/jpeg";
  const original = new Blob([bytes as BlobPart], { type: mime });
  // Ya viene girada según la cámara. Safari abre las HEIC solo; en los demás navegadores se usa el conversor.
  const img = await createImageBitmap(original).catch((e) => (type === "heic" ? decodeHeic(bytes) : Promise.reject(e)));
  try {
    const small = fitWithin(img.width, img.height, THUMB_SIZE);
    const mini = draw(img, small.width, small.height);
    const gray = looksGray(mini.ctx.getImageData(0, 0, small.width, small.height).data);
    let thumb = mini.canvas.toDataURL("image/jpeg", 0.72);
    if (thumb.length > THUMB_MAX_BYTES * 1.3) thumb = mini.canvas.toDataURL("image/jpeg", 0.45);

    const asIs = type !== "heic" && cameraNotes(bytes).orientation === 1 && bytes.length <= REQUEST_MAX_BYTES;
    if (asIs) return { blob: original, thumb, gray };
    for (const [side, quality] of [[PICTURE_MAX_SIDE, 0.92], [PICTURE_MAX_SIDE, 0.82], [2400, 0.82], [1800, 0.78]] as const) {
      const size = fitWithin(img.width, img.height, side);
      const blob = await toJpg(draw(img, size.width, size.height).canvas, quality);
      if (blob && blob.size <= REQUEST_MAX_BYTES) return { blob, thumb, gray };
    }
    throw new Error("La foto es demasiado grande para subirla.");
  } finally {
    img.close();
  }
}

export type StoredPicture = { storageKey: string; storageProvider: string; mimeType: string; sizeBytes: number };
export class UploadError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new UploadError("Se cortó la conexión. Revisa tu internet y prueba de nuevo.", "OFFLINE");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) throw new UploadError(body?.error ?? (res.status === 413 ? "El archivo es demasiado grande." : "No se pudo subir el archivo."), body?.code);
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Sube el archivo. Un PDF que no cabe en una petición va directo al almacenamiento y el servidor lo revisa después. */
export async function uploadFile(patientId: string, blob: Blob, kind: "PHOTO" | "XRAY" | "EXAM_PDF"): Promise<StoredPicture> {
  if (blob.size > REQUEST_MAX_BYTES && kind === "EXAM_PDF") {
    const { direct } = await call<{ direct: { url: string; fields: Record<string, string>; storageKey: string; reservationId: string } | null }>("/api/imaging/upload/direct", json("POST", { patientId, sizeBytes: blob.size }));
    if (direct) {
      const form = new FormData();
      for (const [k, v] of Object.entries(direct.fields)) form.append(k, v);
      form.append("file", blob, "examen.pdf");
      const sent = await fetch(direct.url, { method: "POST", body: form }).catch(() => null);
      if (!sent) throw new UploadError("Se cortó la conexión. Revisa tu internet y prueba de nuevo.", "OFFLINE");
      if (!sent.ok) throw new UploadError("El PDF es demasiado pesado para guardarlo. Pide una versión más liviana o divídelo en partes.");
      return (await call<{ file: StoredPicture }>("/api/imaging/upload/direct", json("PUT", { patientId, storageKey: direct.storageKey, reservationId: direct.reservationId }))).file;
    }
  }
  const form = new FormData();
  form.append("file", blob, kind === "EXAM_PDF" ? "examen.pdf" : "imagen.jpg");
  form.append("patientId", patientId);
  form.append("kind", kind);
  return (await call<{ file: StoredPicture }>("/api/imaging/upload", { method: "POST", body: form })).file;
}

export async function saveToFile(patientId: string, body: Record<string, unknown>): Promise<string> {
  return (await call<{ item: { id: string } }>(`/api/patients/${patientId}/imaging`, json("POST", body))).item.id;
}

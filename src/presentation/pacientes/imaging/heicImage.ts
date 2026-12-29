"use client";

type Decoded = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } | null;

/** PA14 · Foto HEIC del iPhone en un navegador que no sabe abrirla (Chrome y Edge). Ya viene derecha. */
export async function decodeHeic(bytes: Uint8Array): Promise<ImageBitmap> {
  const worker = new Worker(new URL("./heic.worker.ts", import.meta.url));
  try {
    const photo = await new Promise<Decoded>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Decoded>) => resolve(e.data);
      worker.onerror = () => reject(new Error("No se pudo cargar el conversor de fotos."));
      worker.postMessage(bytes);
    });
    if (!photo) throw new Error("La foto está dañada.");
    return await createImageBitmap(new ImageData(photo.data, photo.width, photo.height));
  } finally {
    worker.terminate();
  }
}

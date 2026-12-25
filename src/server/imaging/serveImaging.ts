import { NextResponse } from "next/server";
import { parseLegacyCloudinaryUrl } from "@/lib/cloudinary";
import { detectImagingType } from "@/server/imaging/fileSignature";
import { getImagingFile } from "@/server/imaging/imagingStorage";

/** Fila mínima para servir el archivo (privado de PA14, o URL pública heredada de antes). */
export type ImagingFileRow = {
  id: string;
  studyName: string;
  imageUrl: string | null;
  storageKey: string | null;
  storageProvider: string | null;
  mimeType: string | null;
};

export const hasImagingFile = (row: Pick<ImagingFileRow, "imageUrl" | "storageKey">) => Boolean(row.storageKey || row.imageUrl);

/** Bytes del archivo y su tipo real. null si el registro no tiene archivo o la URL heredada no es de la cuenta. */
export async function loadImagingBytes(row: ImagingFileRow): Promise<{ buffer: Buffer; mime: string } | null> {
  if (row.storageKey && row.storageProvider) {
    const mime = row.mimeType ?? "application/octet-stream";
    const buffer = await getImagingFile({ storageKey: row.storageKey, storageProvider: row.storageProvider, mimeType: mime });
    return { buffer, mime: detectImagingType(buffer)?.mime ?? mime };
  }
  if (row.imageUrl) {
    // Heredado: solo URLs de la cuenta de Cloudinary configurada (la ruta no sirve de puente a otros sitios).
    if (!parseLegacyCloudinaryUrl(row.imageUrl)) return null;
    const res = await fetch(row.imageUrl, { cache: "no-store", redirect: "error" });
    if (!res.ok) throw new Error("No se pudo leer el archivo heredado.");
    const buffer = Buffer.from(await res.arrayBuffer());
    const type = detectImagingType(buffer);
    if (!type) return null; // Nunca se sirve algo que no sea imagen o PDF.
    return { buffer, mime: type.mime };
  }
  return null;
}

function safeFileName(name: string, mime: string) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 _-]+/g, "").trim().slice(0, 60) || "estudio";
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return `${base}.${ext}`;
}

/** Respuesta con el archivo: privada, sin caché compartida, sin que el navegador adivine el tipo. */
export function imagingFileResponse(file: { buffer: Buffer; mime: string }, studyName: string, disposition: "inline" | "attachment" = "inline") {
  // En flujo: una respuesta completa de más de 4,5 MB la corta el servidor de producción.
  return new NextResponse(new Blob([new Uint8Array(file.buffer)]).stream(), {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(file.buffer.length),
      "Content-Disposition": `${disposition}; filename="${safeFileName(studyName, file.mime)}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      // Las imágenes van en sandbox; el PDF no (el visor de PDF de Chrome se niega a abrir con sandbox).
      "Content-Security-Policy":
        file.mime === "application/pdf" ? "default-src 'none'; frame-ancestors 'self'" : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox",
      "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export const imagingFileSelect = { id: true, studyName: true, imageUrl: true, storageKey: true, storageProvider: true, mimeType: true } as const;

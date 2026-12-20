import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { destroyImagingAsset, downloadPrivateImaging, uploadImagingAsset } from "@/lib/cloudinary";
import { imagingFolder, type ImagingFileType } from "@/server/imaging/fileSignature";

/**
 * PA14 · Almacenamiento PRIVADO de imagenología.
 *
 * - "cloudinary" (por defecto): `type: "authenticated"` en `clinics/{clinicId}/patients/{patientId}/…`; se lee con
 *   una URL de descarga firmada de 5 minutos que solo usa el servidor (nunca llega al navegador).
 * - "local" (`IMAGING_STORAGE=local`, solo desarrollo y pruebas): archivos en `.data/imaging/…`, fuera de `public/`.
 *
 * El navegador recibe el archivo únicamente por `GET /api/patients/[id]/imaging/[imagingId]/file`.
 */
export type StorageProvider = "cloudinary" | "local";

export function imagingProvider(): StorageProvider {
  return process.env.IMAGING_STORAGE?.trim().toLowerCase() === "local" ? "local" : "cloudinary";
}

const LOCAL_ROOT = () => path.resolve(process.cwd(), ".data", "imaging");

function localPath(storageKey: string) {
  if (!/^clinics\/[A-Za-z0-9_-]+\/patients\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(storageKey)) throw new Error("Clave de archivo inválida.");
  const full = path.resolve(LOCAL_ROOT(), storageKey);
  if (!full.startsWith(LOCAL_ROOT() + path.sep)) throw new Error("Clave de archivo inválida.");
  return full;
}

/** `type` admite también audio y documentos (2.1: adjuntos guardados desde la bandeja). */
export async function putImagingFile(input: { buffer: Buffer; type: ImagingFileType | { mime: string; ext: string }; clinicId: string; patientId: string }) {
  const storageKey = `${imagingFolder(input.clinicId, input.patientId)}/${randomUUID().replace(/-/g, "")}`;
  const provider = imagingProvider();
  if (provider === "local") {
    const file = localPath(storageKey);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, input.buffer);
  } else {
    await uploadImagingAsset(input.buffer, { publicId: storageKey, mimeType: input.type.mime });
  }
  return { storageKey, storageProvider: provider, mimeType: input.type.mime, sizeBytes: input.buffer.length };
}

export async function getImagingFile(input: { storageKey: string; storageProvider: string; mimeType: string }): Promise<Buffer> {
  if (input.storageProvider === "local") return readFile(localPath(input.storageKey));
  if (input.storageProvider === "cloudinary") return downloadPrivateImaging(input.storageKey, input.mimeType);
  throw new Error("Proveedor de almacenamiento desconocido.");
}

export async function deleteImagingFile(input: { storageKey: string; storageProvider: string; mimeType: string }) {
  if (input.storageProvider === "local") {
    await rm(localPath(input.storageKey), { force: true });
    return;
  }
  await destroyImagingAsset(input.storageKey, { type: "authenticated", mimeType: input.mimeType });
}

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { deleteDicomAsset, dicomDownloadUrl, signDicomUpload } from "@/lib/cloudinary";
import { imagingProvider, type StorageProvider } from "@/server/imaging/imagingStorage";

/**
 * PA18 · Almacenamiento PRIVADO de las instancias DICOM.
 *
 * - "cloudinary": recurso `raw` con `type: "authenticated"`. El navegador sube directo con una firma de un solo
 *   archivo (las funciones de Vercel aceptan 4,5 MB por petición y una radiografía pesa más). El servidor confirma
 *   leyendo el encabezado del archivo ya subido.
 * - "local" (`IMAGING_STORAGE=local`, desarrollo y pruebas): el navegador envía los bytes a la ruta propia.
 *
 * Ruta: `clinics/{clinicId}/patients/{patientId}/studies/{h(study)}/{h(series)}/{h(sop)}`. Los UID van resumidos
 * (SHA-256) para que la ruta no los exponga y no tenga puntos.
 */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const h = (uid: string) => createHash("sha256").update(uid).digest("hex").slice(0, 24);

export function dicomStorageKey(input: { clinicId: string; patientId: string; studyUid: string; seriesUid: string; sopUid: string }) {
  if (!SAFE_ID.test(input.clinicId) || !SAFE_ID.test(input.patientId)) throw new Error("Identificador inválido.");
  return `clinics/${input.clinicId}/patients/${input.patientId}/studies/${h(input.studyUid)}/${h(input.seriesUid)}/${h(input.sopUid)}`;
}

/** Carpeta del estudio (para registrar el espacio usado). */
export function dicomStudyFolder(input: { clinicId: string; patientId: string; studyUid: string }) {
  if (!SAFE_ID.test(input.clinicId) || !SAFE_ID.test(input.patientId)) throw new Error("Identificador inválido.");
  return `clinics/${input.clinicId}/patients/${input.patientId}/studies/${h(input.studyUid)}`;
}

const LOCAL_ROOT = () => path.resolve(process.cwd(), ".data", "imaging");
const KEY_RE = /^clinics\/[A-Za-z0-9_-]+\/patients\/[A-Za-z0-9_-]+\/studies\/[a-f0-9]{24}\/[a-f0-9]{24}\/[a-f0-9]{24}$/;

function localPath(storageKey: string) {
  if (!KEY_RE.test(storageKey)) throw new Error("Clave de archivo inválida.");
  const full = path.resolve(LOCAL_ROOT(), `${storageKey}.dcm`);
  if (!full.startsWith(LOCAL_ROOT() + path.sep)) throw new Error("Clave de archivo inválida.");
  return full;
}

export const dicomProvider = (): StorageProvider => imagingProvider();

/** Datos para que el navegador suba una instancia directo a Cloudinary (solo con el proveedor "cloudinary"). */
export function dicomUploadTicket(storageKey: string) {
  if (!KEY_RE.test(storageKey)) throw new Error("Clave de archivo inválida.");
  return signDicomUpload(storageKey);
}

/** Guarda los bytes (solo proveedor local; en Cloudinary sube el navegador). */
export async function putDicomLocal(storageKey: string, bytes: Uint8Array) {
  const file = localPath(storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
}

/**
 * Lee los primeros `maxBytes` del archivo guardado (para validar el encabezado sin traer la imagen entera).
 * Devuelve también si el archivo terminó antes (el tamaño real en ese caso).
 */
export async function readDicomHead(storageKey: string, provider: string, maxBytes = 512 * 1024): Promise<{ bytes: Uint8Array; complete: boolean; size: number | null } | null> {
  if (provider === "local") {
    try {
      const buf = await readFile(localPath(storageKey));
      return { bytes: new Uint8Array(buf.subarray(0, maxBytes)), complete: buf.length <= maxBytes, size: buf.length };
    } catch {
      return null;
    }
  }
  if (provider !== "cloudinary") throw new Error("Proveedor de almacenamiento desconocido.");
  const res = await fetch(dicomDownloadUrl(storageKey), { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error("No se pudo leer la instancia subida.");
  const declared = Number(res.headers.get("content-length"));
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let complete = false;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) {
      complete = true;
      break;
    }
    chunks.push(value);
    total += value.length;
  }
  if (!complete) await reader.cancel().catch(() => undefined);
  const out = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - off);
    out.set(c.subarray(0, take), off);
    off += take;
    if (off >= out.length) break;
  }
  return { bytes: out, complete, size: complete ? total : Number.isFinite(declared) && declared > 0 ? declared : null };
}

/** Respuesta en flujo con el archivo (sin pasar por la memoria entera ni por el tope de 4,5 MB de Vercel). */
export async function openDicomStream(storageKey: string, provider: string): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; length: number | null }> {
  if (provider === "local") {
    const buf = await readFile(localPath(storageKey));
    return { body: new Uint8Array(buf), length: buf.length };
  }
  if (provider !== "cloudinary") throw new Error("Proveedor de almacenamiento desconocido.");
  const res = await fetch(dicomDownloadUrl(storageKey), { cache: "no-store" });
  if (!res.ok || !res.body) throw new Error("No se pudo leer la instancia.");
  const len = Number(res.headers.get("content-length"));
  return { body: res.body, length: Number.isFinite(len) && len > 0 ? len : null };
}

export async function deleteDicomFile(storageKey: string, provider: string) {
  if (provider === "local") {
    await rm(localPath(storageKey), { force: true });
    return;
  }
  await deleteDicomAsset(storageKey);
}

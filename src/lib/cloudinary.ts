import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

let configured = false;

function ensureCloudinaryConfig() {
  if (configured) return;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary no está configurado. Completa CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET.");
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });

  configured = true;
}

export function generateChatUploadSignature() {
  ensureCloudinaryConfig();

  const timestamp = Math.round(Date.now() / 1000);
  const folder = "medigest/chat-attachments";

  const signature = cloudinary.utils.api_sign_request(
    { timestamp, folder },
    process.env.CLOUDINARY_API_SECRET!
  );

  return {
    timestamp,
    signature,
    folder,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME!,
    apiKey: process.env.CLOUDINARY_API_KEY!,
  };
}

export async function uploadProfileImage(fileBuffer: Buffer, userId: string) {
  ensureCloudinaryConfig();

  const dataUri = `data:image/png;base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: "medigest/profiles",
    public_id: `profile-${userId}-${Date.now()}`,
    overwrite: true,
    resource_type: "image",
  });

  return result.secure_url;
}

/** Lo que se guarda de una imagen pública subida: URL, id en Cloudinary y peso real (para el espacio de la sede). */
export type UploadedAsset = { url: string; publicId: string; bytes: number };
const asset = (r: { secure_url: string; public_id: string; bytes?: number }): UploadedAsset => ({ url: r.secure_url, publicId: r.public_id, bytes: Number(r.bytes ?? 0) });

/** Borra una imagen pública propia (logo de la sede o firma). Si ya no estaba, no falla. */
export async function destroyPublicImage(publicId: string) {
  ensureCloudinaryConfig();
  await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
}

/** Portada de un evento (Discord recomienda 800 × 320): se limita a 1600 px de ancho. */
export async function uploadEventCover(fileBuffer: Buffer, clinicId: string, mimeType: string) {
  ensureCloudinaryConfig();

  const safeMimeType = mimeType?.trim() || "image/jpeg";
  const dataUri = `data:${safeMimeType};base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: `medigest/event-covers/${clinicId}`,
    resource_type: "image",
    transformation: [{ width: 1600, crop: "limit" }],
  });

  return asset(result);
}

/** Imagen de un correo de campaña: se limita a 1200 px de ancho. */
export async function uploadCampaignImage(fileBuffer: Buffer, clinicId: string, mimeType: string) {
  ensureCloudinaryConfig();

  const safeMimeType = mimeType?.trim() || "image/jpeg";
  const dataUri = `data:${safeMimeType};base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: `medigest/campaign-images/${clinicId}`,
    resource_type: "image",
    transformation: [{ width: 1200, crop: "limit" }],
  });

  return asset(result);
}

export type CampaignImage = { id: string; url: string; width: number; height: number; bytes: number; format: string; createdAt: string };

/** Biblioteca de imágenes de campañas de una sede (su carpeta en Cloudinary), las más nuevas primero. */
export async function listCampaignImages(clinicId: string): Promise<CampaignImage[]> {
  ensureCloudinaryConfig();
  const res = (await cloudinary.api.resources({ type: "upload", resource_type: "image", prefix: `medigest/campaign-images/${clinicId}/`, max_results: 100 })) as {
    resources: Array<{ public_id: string; secure_url: string; width: number; height: number; bytes: number; format: string; created_at: string }>;
  };
  return res.resources
    .map((r) => ({ id: r.public_id, url: r.secure_url, width: r.width, height: r.height, bytes: r.bytes, format: r.format, createdAt: r.created_at }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Quita una imagen de la biblioteca; solo dentro de la carpeta de esa sede. */
export async function deleteCampaignImage(clinicId: string, publicId: string) {
  ensureCloudinaryConfig();
  if (!publicId.startsWith(`medigest/campaign-images/${clinicId}/`)) throw new Error("Imagen no válida.");
  await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
}

export async function uploadClinicLogo(fileBuffer: Buffer, clinicId: string, mimeType: string) {
  ensureCloudinaryConfig();

  const safeMimeType = mimeType?.trim() || "image/png";
  const dataUri = `data:${safeMimeType};base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: "medigest/clinic-logos",
    public_id: `logo-${clinicId}`,
    overwrite: true,
    invalidate: true,
    resource_type: "image",
    // Normalizamos a PNG: jsPDF no sabe dibujar SVG en los PDF.
    format: "png",
  });

  return asset(result);
}

export async function uploadDoctorSignature(fileBuffer: Buffer, userId: string, mimeType: string) {
  ensureCloudinaryConfig();

  const safeMimeType = mimeType?.trim() || "image/png";
  const dataUri = `data:${safeMimeType};base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: "medigest/signatures",
    public_id: `signature-${userId}`,
    overwrite: true,
    invalidate: true,
    resource_type: "image",
    // PNG conserva la transparencia: una firma con fondo blanco taparia la linea del PDF.
    format: "png",
  });

  return asset(result);
}

/**
 * PA14 · Imagenología PRIVADA: `type: "authenticated"` (no hay URL pública) en la carpeta de la sede y el paciente.
 * `publicId` = `clinics/{clinicId}/patients/{patientId}/{id}`. Los PDF van como recurso "image" (Cloudinary los admite).
 */
export async function uploadImagingAsset(fileBuffer: Buffer, input: { publicId: string; mimeType: string }) {
  ensureCloudinaryConfig();
  const dataUri = `data:${input.mimeType};base64,${fileBuffer.toString("base64")}`;
  await cloudinary.uploader.upload(dataUri, {
    public_id: input.publicId,
    type: "authenticated",
    resource_type: privateResourceType(input.mimeType),
    overwrite: false,
  });
}

const FORMAT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "video/mp4": "mp4",
};

/**
 * 2.1: imágenes y PDF van como "image" (como siempre); audio y video como "video"; el resto (Word, Excel) como "raw".
 * Lo ya guardado (imágenes y PDF) no cambia.
 */
export function privateResourceType(mimeType: string | null | undefined): "image" | "video" | "raw" {
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.startsWith("image/") || mime === "application/pdf") return "image";
  if (mime.startsWith("audio/") || mime.startsWith("video/")) return "video";
  return "raw";
}

/** URL de descarga firmada que vence en `ttlSeconds` (≤ 300). Solo la usa el servidor para traer el archivo. */
export function privateImagingDownloadUrl(publicId: string, mimeType: string, ttlSeconds = 300) {
  ensureCloudinaryConfig();
  const resourceType = privateResourceType(mimeType);
  return cloudinary.utils.private_download_url(publicId, resourceType === "raw" ? "" : FORMAT_BY_MIME[mimeType] ?? "jpg", {
    type: "authenticated",
    resource_type: resourceType,
    expires_at: Math.floor(Date.now() / 1000) + Math.min(Math.max(ttlSeconds, 30), 300),
  });
}

/** Trae los bytes de un archivo privado (el navegador nunca ve la URL firmada). */
export async function downloadPrivateImaging(publicId: string, mimeType: string): Promise<Buffer> {
  const res = await fetch(privateImagingDownloadUrl(publicId, mimeType), { cache: "no-store" });
  if (!res.ok) throw new Error("No se pudo leer el archivo de imagenología.");
  return Buffer.from(await res.arrayBuffer());
}

export async function destroyImagingAsset(publicId: string, input: { type: "authenticated" | "upload"; mimeType?: string }) {
  ensureCloudinaryConfig();
  const result = (await cloudinary.uploader.destroy(publicId, { type: input.type, resource_type: privateResourceType(input.mimeType), invalidate: true })) as { result?: string };
  if (result?.result !== "ok" && result?.result !== "not found") throw new Error("Cloudinary no confirmó el borrado.");
}

/**
 * Registros anteriores a PA14 guardaron una URL pública de Cloudinary. Se aceptan solo de la cuenta configurada
 * (evita que la ruta del servidor sirva de puente a cualquier URL) y devuelve su public_id y tipo de recurso.
 */
export function parseLegacyCloudinaryUrl(url: string): { publicId: string; resourceType: "image" | "raw" | "video"; format: string | null } | null {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  if (!cloud) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  // /{cloud}/{resource}/upload/[transformaciones/][v123/]{public_id}.{ext}
  if (parts[0] !== cloud || parts[2] !== "upload") return null;
  const resourceType = parts[1] === "raw" || parts[1] === "video" ? parts[1] : parts[1] === "image" ? "image" : null;
  if (!resourceType) return null;
  let rest = parts.slice(3);
  const versionIdx = rest.findIndex((p) => /^v\d+$/.test(p));
  if (versionIdx >= 0) rest = rest.slice(versionIdx + 1);
  if (rest.length === 0) return null;
  const last = rest[rest.length - 1];
  const dot = resourceType === "raw" ? -1 : last.lastIndexOf(".");
  const format = dot > 0 ? last.slice(dot + 1) : null;
  rest[rest.length - 1] = dot > 0 ? last.slice(0, dot) : last;
  return { publicId: decodeURIComponent(rest.join("/")), resourceType, format };
}

/** True cuando las tres variables de Cloudinary estan definidas (en local suelen faltar). */
export function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() && process.env.CLOUDINARY_API_KEY?.trim() && process.env.CLOUDINARY_API_SECRET?.trim()
  );
}

/** Firma para que el navegador suba directo a la carpeta de archivos del panel de una sede. */
export function generateDashboardUploadSignature(clinicId: string) {
  ensureCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);
  const folder = `medigest/dashboard/${clinicId}`;
  const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, process.env.CLOUDINARY_API_SECRET!);
  return { timestamp, signature, folder, cloudName: process.env.CLOUDINARY_CLOUD_NAME!, apiKey: process.env.CLOUDINARY_API_KEY! };
}

/** Borra un archivo del panel; solo dentro de la carpeta de esa sede. */
export async function deleteDashboardAsset(clinicId: string, publicId: string, resourceType: "image" | "raw" | "video") {
  ensureCloudinaryConfig();
  if (!publicId.startsWith(`medigest/dashboard/${clinicId}/`)) throw new Error("Archivo no válido.");
  await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
}

/**
 * PA18 · Firma de UNA subida directa del navegador de una instancia DICOM: recurso `raw`, privado
 * (`type: "authenticated"`), con la ruta fija que eligió el servidor y sin sobrescribir. Vence en 1 hora
 * (Cloudinary rechaza firmas con más de 1 hora).
 */
export function signDicomUpload(publicId: string) {
  ensureCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);
  const params = { overwrite: "false", public_id: publicId, timestamp, type: "authenticated" };
  const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET!);
  return {
    url: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME!.trim()}/raw/upload`,
    fields: { ...params, timestamp: String(timestamp), signature, api_key: process.env.CLOUDINARY_API_KEY!.trim() },
  };
}

/**
 * Firma de UNA subida directa del navegador de un PDF que no cabe en una petición al servidor (4,5 MB). Queda privado y
 * en el mismo tipo de recurso que los demás PDF (`image`), así se lee por la misma ruta.
 */
export function signPrivatePdfUpload(publicId: string) {
  ensureCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);
  const params = { overwrite: "false", public_id: publicId, timestamp, type: "authenticated" };
  const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET!);
  return {
    url: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME!.trim()}/image/upload`,
    fields: { ...params, timestamp: String(timestamp), signature, api_key: process.env.CLOUDINARY_API_KEY!.trim() },
  };
}

/**
 * Cloudinary le agrega a los archivos `raw` la extensión del nombre con que se suben: la clave `…/abc` queda guardada
 * como `…/abc.dcm`. Para leer o borrar hay que pedirla con la extensión; sin ella responde 404.
 */
export const dicomAssetId = (storageKey: string) => `${storageKey}.dcm`;

/** URL de descarga firmada (5 minutos) de una instancia DICOM privada. Solo la usa el servidor. */
export function dicomDownloadUrl(publicId: string) {
  ensureCloudinaryConfig();
  return cloudinary.utils.private_download_url(dicomAssetId(publicId), "", {
    type: "authenticated",
    resource_type: "raw",
    expires_at: Math.floor(Date.now() / 1000) + 300,
  });
}

export async function deleteDicomAsset(publicId: string) {
  ensureCloudinaryConfig();
  const result = (await cloudinary.uploader.destroy(dicomAssetId(publicId), { type: "authenticated", resource_type: "raw", invalidate: true })) as { result?: string };
  if (result?.result !== "ok" && result?.result !== "not found") throw new Error("Cloudinary no confirmó el borrado.");
}

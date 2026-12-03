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
    throw new Error("Cloudinary no esta configurado. Completa CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET.");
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

  return result.secure_url;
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

  return result.secure_url;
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

  return result.secure_url;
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

  return result.secure_url;
}

export async function uploadImagingAsset(fileBuffer: Buffer, userId: string, mimeType: string) {
  ensureCloudinaryConfig();

  const safeMimeType = mimeType?.trim() || "application/octet-stream";
  const dataUri = `data:${safeMimeType};base64,${fileBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: "medigest/imaging",
    public_id: `imaging-${userId}-${Date.now()}`,
    overwrite: false,
    resource_type: "auto",
  });

  return result.secure_url;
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

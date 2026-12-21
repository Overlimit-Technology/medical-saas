import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { deleteCampaignImage, listCampaignImages, uploadCampaignImage } from "@/lib/cloudinary";
import { StorageFullError, StorageService, storageFullBody } from "@/server/storage/StorageService";
import { eventErrorResponse } from "@/server/events/http";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Biblioteca de imágenes de campañas, una por sede (carpeta propia en Cloudinary).
 * GET la lista; POST (multipart, campo "file") sube una JPG, PNG o WebP de hasta 5 MB; DELETE ?id= la quita.
 * Ver: quien ve campañas (Interesados). Subir y quitar: solo administración, igual que editar campañas.
 */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await listCampaignImages(session.clinicId) });
  } catch (error) {
    if (error instanceof Error && /acceso|permiso|sesi/i.test(error.message)) return eventErrorResponse(error, "No se pudo cargar la biblioteca.");
    console.error("[crm/email/imagen] GET falló:", error);
    await reportError(error, { source: "api", route: "/api/crm/email/imagen", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo cargar la biblioteca de imágenes. Revisa que Cloudinary esté configurado." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");

    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Archivo no válido." }, { status: 400 });
    if (!TYPES.has(file.type)) {
      return NextResponse.json({ ok: false, error: "La imagen tiene que ser JPG, PNG o WebP." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: `La imagen no puede superar 5 MB (pesa ${(file.size / 1048576).toFixed(1)} MB).` }, { status: 400 });
    }

    // F-078: las imágenes de campañas cuentan en el espacio de la sede; si no cabe, no se sube.
    const reservation = await StorageService.reserve({ clinicId: session.clinicId, category: "MEDIA", sizeBytes: file.size, uploadedById: session.userId });
    try {
      const up = await uploadCampaignImage(Buffer.from(await file.arrayBuffer()), session.clinicId, file.type);
      await StorageService.commit(reservation, { storageKey: up.publicId, storageProvider: "cloudinary", mimeType: file.type, sizeBytes: up.bytes || undefined, ownerType: "CampaignImage", ownerId: up.publicId }, { userId: session.userId, role: session.role });
      return NextResponse.json({ ok: true, url: up.url }, { status: 201 });
    } catch (error) {
      await StorageService.release(reservation).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: 507 });
    if (error instanceof Error && /acceso|permiso|sesi/i.test(error.message)) return eventErrorResponse(error, "No se pudo subir la imagen.");
    console.error("[crm/email/imagen] POST falló:", error);
    await reportError(error, { source: "api", route: "/api/crm/email/imagen", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo subir la imagen. Revisa que Cloudinary esté configurado." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const id = new URL(req.url).searchParams.get("id") ?? "";
    await deleteCampaignImage(session.clinicId, id);
    await StorageService.markDeleted(session.clinicId, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo quitar la imagen.");
  }
}

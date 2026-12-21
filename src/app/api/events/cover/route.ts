import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canCreateEvents } from "@/server/events/EventsService";
import { eventErrorResponse } from "@/server/events/http";
import { uploadEventCover } from "@/lib/cloudinary";
import { StorageFullError, StorageService, storageFullBody } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;

/** POST /api/events/cover (multipart, campo "file") -> sube la imagen de portada y devuelve su URL. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canCreateEvents(session)) throw new Error("Acceso denegado: no puedes subir portadas de eventos.");

    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Archivo no válido." }, { status: 400 });
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ ok: false, error: "La portada tiene que ser una imagen (JPG, PNG o WebP)." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: `La imagen no puede superar 5 MB (pesa ${(file.size / 1048576).toFixed(1)} MB).` }, { status: 400 });
    }

    // F-078: la portada cuenta en el espacio de la sede; si no cabe, no se sube.
    const reservation = await StorageService.reserve({ clinicId: session.clinicId, category: "MEDIA", sizeBytes: file.size, uploadedById: session.userId });
    try {
      const up = await uploadEventCover(Buffer.from(await file.arrayBuffer()), session.clinicId, file.type);
      await StorageService.commit(reservation, { storageKey: up.publicId, storageProvider: "cloudinary", mimeType: file.type, sizeBytes: up.bytes || undefined, ownerType: "EventCover", ownerId: up.publicId }, { userId: session.userId, role: session.role });
      return NextResponse.json({ ok: true, url: up.url }, { status: 201 });
    } catch (error) {
      await StorageService.release(reservation).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: 507 });
    console.error("[events/cover] POST falló:", error);
    return eventErrorResponse(error, "No se pudo subir la portada.");
  }
}

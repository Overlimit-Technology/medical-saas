import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { uploadCampaignImage } from "@/lib/cloudinary";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;

/** POST /api/crm/email/imagen (multipart, campo "file") -> sube una imagen para un bloque del correo y devuelve su URL. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();

    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Archivo no válido." }, { status: 400 });
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ ok: false, error: "La imagen tiene que ser JPG, PNG o WebP." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: `La imagen no puede superar 5 MB (pesa ${(file.size / 1048576).toFixed(1)} MB).` }, { status: 400 });
    }

    const url = await uploadCampaignImage(Buffer.from(await file.arrayBuffer()), session.clinicId, file.type);
    return NextResponse.json({ ok: true, url }, { status: 201 });
  } catch (error) {
    console.error("[crm/email/imagen] POST falló:", error);
    return NextResponse.json({ ok: false, error: "No se pudo subir la imagen. Revisa que Cloudinary esté configurado." }, { status: 500 });
  }
}

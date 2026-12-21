import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { destroyPublicImage, uploadClinicLogo } from "@/lib/cloudinary";
import { StorageService } from "@/server/storage/StorageService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    // Forma objeto: la forma string descarta isSuperAdmin y deja fuera al super admin.
    requireRole(session, ["ADMIN"]);

    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Archivo no valido." }, { status: 400 });
    }

    // Mismo criterio que /api/profile/upload; Cloudinary normaliza el resto.
    if (!file.type.startsWith("image/")) {
      return NextResponse.json(
        { ok: false, error: `Solo se permiten imagenes (recibido: ${file.type || "desconocido"}).` },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      return NextResponse.json(
        { ok: false, error: `El logo no puede superar 2 MB (pesa ${mb} MB).` },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadClinicLogo(buffer, session.clinicId, file.type);
    const logoUrl = uploaded.url;

    await prisma.clinic.update({
      where: { id: session.clinicId },
      data: { logo: logoUrl },
    });
    // F-078: el logo cuenta en el espacio de la sede (reemplaza al anterior, que se sobrescribe en Cloudinary).
    await StorageService.recordReplacement({ clinicId: session.clinicId, category: "MEDIA", ownerType: "ClinicLogo", ownerId: session.clinicId, sizeBytes: uploaded.bytes || buffer.length, storageKey: uploaded.publicId, mimeType: "image/png", uploadedById: session.userId }).catch((e) =>
      console.error("[clinic-profile/logo] espacio", e instanceof Error ? e.message : e)
    );

    return NextResponse.json({ ok: true, logoUrl }, { status: 201 });
  } catch (error) {
    console.error("[clinic-profile/logo] POST fallo:", error);
    return apiError(error, "No se pudo subir el logo.");
  }
}

export async function DELETE() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);

    const clinic = await prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { logo: true } });
    await prisma.clinic.update({
      where: { id: session.clinicId },
      data: { logo: null },
    });
    // F-078: quitar el logo lo borra de Cloudinary y libera su espacio. Si el borrado falla, el logo igual se quita.
    if (clinic?.logo?.includes("res.cloudinary.com")) {
      await destroyPublicImage(`medigest/clinic-logos/logo-${session.clinicId}`).catch((e) => console.error("[clinic-profile/logo] borrar", e instanceof Error ? e.message : e));
    }
    await StorageService.releaseOwned({ clinicId: session.clinicId, ownerType: "ClinicLogo", ownerId: session.clinicId });

    // Limpia tambien el logo antiguo en base64 si quedaba alguno.
    await prisma.clinicSettings.updateMany({
      where: { clinicId: session.clinicId },
      data: { logoBase64: null },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[clinic-profile/logo] DELETE fallo:", error);
    return apiError(error, "No se pudo quitar el logo.");
  }
}

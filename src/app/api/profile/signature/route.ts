import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { destroyPublicImage, uploadDoctorSignature } from "@/lib/cloudinary";
import { StorageService } from "@/server/storage/StorageService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Cada usuario administra unicamente su propia firma, por eso no hay guarda de rol:
 * el userId sale de la sesion y nunca del cuerpo de la peticion.
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();

    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Archivo no valido." }, { status: 400 });
    }

    if (!file.type.startsWith("image/")) {
      return NextResponse.json(
        { ok: false, error: `Solo se permiten imagenes (recibido: ${file.type || "desconocido"}).` },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      return NextResponse.json(
        { ok: false, error: `La firma no puede superar 2 MB (pesa ${mb} MB).` },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadDoctorSignature(buffer, session.userId, file.type);
    const signatureUrl = uploaded.url;

    // updateMany en vez de update: si el usuario aun no tiene ficha de perfil,
    // preferimos un mensaje claro antes que el P2025 crudo de Prisma.
    const { count } = await prisma.userProfile.updateMany({
      where: { userId: session.userId },
      data: { signatureUrl },
    });

    if (count === 0) {
      return NextResponse.json(
        { ok: false, error: "Completa tu nombre y apellido en el perfil antes de subir la firma." },
        { status: 400 }
      );
    }

    // F-078: la firma cuenta en el espacio de la sede actual; al cambiarla se libera la anterior en todas sus sedes.
    await StorageService.recordReplacement({ clinicId: session.clinicId, category: "SIGNATURE", ownerType: "UserSignature", ownerId: session.userId, sizeBytes: uploaded.bytes || buffer.length, storageKey: uploaded.publicId, mimeType: "image/png", uploadedById: session.userId, everywhere: true }).catch((e) =>
      console.error("[profile/signature] espacio", e instanceof Error ? e.message : e)
    );

    return NextResponse.json({ ok: true, signatureUrl }, { status: 201 });
  } catch (error) {
    console.error("[profile/signature] POST fallo:", error);
    return apiError(error, "No se pudo subir la firma.");
  }
}

export async function DELETE() {
  try {
    const session = await requireClinicSession();

    const profile = await prisma.userProfile.findUnique({ where: { userId: session.userId }, select: { signatureUrl: true } });
    await prisma.userProfile.updateMany({
      where: { userId: session.userId },
      data: { signatureUrl: null },
    });
    // F-078: quitar la firma la borra de Cloudinary y libera su espacio. Los PDF ya emitidos la llevan incrustada.
    if (profile?.signatureUrl?.includes("res.cloudinary.com")) {
      await destroyPublicImage(`medigest/signatures/signature-${session.userId}`).catch((e) => console.error("[profile/signature] borrar", e instanceof Error ? e.message : e));
    }
    await StorageService.releaseOwned({ ownerType: "UserSignature", ownerId: session.userId });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[profile/signature] DELETE fallo:", error);
    return apiError(error, "No se pudo quitar la firma.");
  }
}

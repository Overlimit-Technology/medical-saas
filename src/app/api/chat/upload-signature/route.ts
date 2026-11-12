import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { generateChatUploadSignature } from "@/lib/cloudinary";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    await requireClinicSession();

    const data = generateChatUploadSignature();

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudo generar la firma de subida.");
  }
}

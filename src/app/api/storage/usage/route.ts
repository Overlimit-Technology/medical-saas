import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { StorageService } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";

/** PS04 · Uso del espacio de la sede activa (solo totales por categoría; nada de pacientes ni archivos). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const usage = await StorageService.usage(session.clinicId);
    return NextResponse.json({ ok: true, usage });
  } catch (error) {
    return apiError(error, "No se pudo leer el uso del espacio.");
  }
}
